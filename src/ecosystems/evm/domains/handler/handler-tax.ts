import { decodeErrorResult, encodeFunctionData, type Hex } from 'viem';
import { getChain, ZERO_ADDRESS } from '../../config/chains';
import { logDevEvent } from '../../../../shared/debug/dev-event-log';
import { FeeMode } from '../routefi/onchain/types';
import { getRouteFiOnchainConfig } from '../routefi/onchain/config';
import type { Address, Token } from '../trading/types';
import { valueMulticall } from '../rpc/value-multicall';
import { handlerTaxAbi } from './handler-tax-abi';
import { createHandlerPublicClient } from './handler-client';
import {
  getHandlerAddress,
  handlerAllowsUnscopedIndependentTax,
  getHandlerCapabilities,
  getHandlerRouteFiContracts,
  getHandlerTaxSampleWei,
  handlerSupportsIndependentTaxProtocols,
  handlerSupportsRoutedTax,
  HANDLER_TAX_MIN_OUT,
  HANDLER_TAX_TRANSFER_PROBE_ADDRESS,
  type HandlerRouteFiContracts,
} from './handler-config';
import { hasCompleteHandlerTaxRoutes } from './handler-tax-quotes';
import { inspectHandlerTaxBuyRoute } from './handler-tax-route-pair';
import {
  buildHandlerTaxResultCacheKey,
  clearHandlerTaxResultCache,
  hydrateHandlerTaxResultCache,
  readHandlerTaxResultCache,
  writeHandlerTaxResultCache,
  type HandlerTaxResultCacheKeyInput,
  type HandlerTaxSimulationMode,
} from './handler-tax-result-cache';
import {
  failedHandlerTaxResult,
  hasMeasuredHandlerTaxEvidence,
  isHandlerTaxExcludedToken,
  resolveHandlerTaxTargetToken,
  unavailableHandlerTaxResult,
  type HandlerTaxResult,
} from './handler-tax-rules';
import type {
  HandlerPreparedTaxRoutes,
  HandlerRoutedTaxSimulationRequest,
  HandlerTaxSimulationRequest,
  HandlerTaxSimulationResult,
} from './handler-types';

export {
  combinePairTax,
  commonTokenTaxResult,
  isHandlerTaxExcludedToken,
  resolveHandlerTaxTargetToken,
} from './handler-tax-rules';
export type { HandlerPairTaxInput, HandlerTaxResult } from './handler-tax-rules';

interface HandlerTaxClient {
  call(input: { to: Address; data: Hex; value?: bigint; account?: Address }): Promise<{ data?: Hex }>;
}

type HandlerTaxBatchRequest =
  | { targetToken: Token; simulationMode: 'paired-route'; request: HandlerRoutedTaxSimulationRequest; cacheKey: string; cacheKeyInput: HandlerTaxResultCacheKeyInput }
  | { targetToken: Token; simulationMode: 'independent-route'; request: HandlerTaxSimulationRequest; cacheKey: string; cacheKeyInput: HandlerTaxResultCacheKeyInput };

const TAX_TRANSFER_BPS = 1000n;
const TAX_BUY = 1;
const TAX_SELL = 2;
const TAX_TRANSFER = 4;
const TAX_FLAGS = TAX_BUY | TAX_SELL | TAX_TRANSFER;
const HANDLER_TAX_CALL_VALUE_WEI = 0n;
const inFlightTaxes = new Map<string, Promise<HandlerTaxResult>>();

function now(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
}

function normalizeAddress(address: string): Address {
  return address.toLowerCase() as Address;
}

export function clearHandlerTaxState(): void {
  inFlightTaxes.clear();
  clearHandlerTaxResultCache();
}

export function buildHandlerTaxSimulationRequest(input: {
  chainId: number;
  targetToken: Token;
  deadline?: bigint;
}): HandlerTaxSimulationRequest {
  const target = normalizeAddress(input.targetToken.address);
  const sampleAmount = getHandlerTaxSampleWei(input.chainId);
  if (!sampleAmount) throw new Error(`Handler tax sample is not configured for chain ${input.chainId}`);
  return {
    buyParams: {
      tokenIn: ZERO_ADDRESS as Address,
      tokenOut: target,
      amountIn: sampleAmount,
      amountOut: 0n,
      feeMode: FeeMode.FROM_INPUT,
    },
    sellParams: {
      tokenIn: target,
      tokenOut: ZERO_ADDRESS as Address,
      amountIn: 0n,
      amountOut: 0n,
      feeMode: FeeMode.FROM_OUTPUT,
    },
    buyMinOut: HANDLER_TAX_MIN_OUT,
    sellMinOut: HANDLER_TAX_MIN_OUT,
    transferBps: TAX_TRANSFER_BPS,
    transferProbe: HANDLER_TAX_TRANSFER_PROBE_ADDRESS,
    flags: TAX_FLAGS,
    deadline: input.deadline ?? BigInt(Math.floor(Date.now() / 1000) + 300),
  };
}

export async function simulateHandlerTokenTax(input: {
  chainId: number;
  tokenIn?: Token;
  tokenOut?: Token;
  targetToken?: Token;
  account?: Address;
  client?: HandlerTaxClient;
}): Promise<HandlerTaxResult> {
  const targetToken = input.targetToken ?? resolveHandlerTaxTargetToken(input);
  if (!targetToken || isHandlerTaxExcludedToken(targetToken)) return unavailableHandlerTaxResult();
  if (!handlerAllowsUnscopedIndependentTax(input.chainId)) return unavailableHandlerTaxResult();
  const handlerAddress = getHandlerAddress(input.chainId);
  const routeFi = getHandlerRouteFiContracts(input.chainId);
  if (!handlerAddress || !routeFi) return unavailableHandlerTaxResult();
  const cacheKeyInput = buildTaxCacheKeyInput({
    chainId: input.chainId,
    targetToken,
    account: input.account,
    handlerAddress,
    simulationMode: 'independent-route',
    routeContextHash: 'handler-internal-unscoped',
  });
  const cacheKey = buildHandlerTaxResultCacheKey(cacheKeyInput);
  await hydrateHandlerTaxResultCache(cacheKeyInput);
  const cached = readHandlerTaxResultCache(input.chainId, cacheKey);
  if (cached?.freshness === 'fresh') return withTaxEvidence(cached.result, 'independent-route', 'fresh');
  const existing = inFlightTaxes.get(cacheKey);
  if (existing) return existing;

  const request = loadHandlerTokenTax({ ...input, targetToken, routeFi }).then((result) => {
    const evidence = withTaxEvidence(result, 'independent-route', 'fresh');
    writeHandlerTaxResultCache({
      keyInput: cacheKeyInput,
      key: cacheKey,
      result: evidence,
    });
    return evidence;
  });
  inFlightTaxes.set(cacheKey, request);
  request.then(
    () => inFlightTaxes.delete(cacheKey),
    () => inFlightTaxes.delete(cacheKey),
  );
  return request;
}

export async function simulateHandlerTokenTaxes(input: {
  chainId: number;
  tokenIn?: Token;
  tokenOut?: Token;
  targetTokens: readonly Token[];
  account?: Address;
  client?: HandlerTaxClient;
  preparedRoutesByToken?: Record<string, HandlerPreparedTaxRoutes>;
  onRefresh?: (results: Record<string, HandlerTaxResult>) => void;
  onRefreshPromise?: (promise: Promise<Record<string, HandlerTaxResult>>) => void;
}): Promise<Record<string, HandlerTaxResult>> {
  const handlerAddress = getHandlerAddress(input.chainId);
  const routeFi = getHandlerRouteFiContracts(input.chainId);
  if (!handlerAddress || !routeFi) return {};
  const uniqueTargets = Array.from(
    new Map(
      input.targetTokens
        .filter((token) => !isHandlerTaxExcludedToken(token))
        .map((token) => [token.address.toLowerCase(), token]),
    ).values(),
  );
  if (!uniqueTargets.length) {
    if (__DEV_EVENT_LOG__) {
      logDevEvent('handler-tax', 'simulate:skip', () => ({
        chainId: input.chainId,
        reason: 'no-targets',
      }));
    }
    return {};
  }

  const client = input.client ?? createHandlerPublicClient(input.chainId);
  const fallbackReasonCounts: Record<string, number> = {};
  const unavailable: Record<string, HandlerTaxResult> = {};
  const requiresPreparedRoutes = input.preparedRoutesByToken !== undefined;
  const baseToken = getChain(input.chainId).wrappedNative?.address ?? ZERO_ADDRESS;
  const requests: HandlerTaxBatchRequest[] = [];
  for (const targetToken of uniqueTargets) {
    const address = targetToken.address.toLowerCase() as Address;
    const base = buildHandlerTaxSimulationRequest({ chainId: input.chainId, targetToken });
    const prepared = input.preparedRoutesByToken?.[address];
    if (
      handlerSupportsRoutedTax(input.chainId)
      && hasCompleteHandlerTaxRoutes(prepared, address, baseToken as Address)
    ) {
      const request: HandlerRoutedTaxSimulationRequest = {
        base,
        buyRoute: prepared.buyQuote.route,
        sellRoute: prepared.sellQuote.route,
        buyExpectedOut: prepared.buyQuote.amountOut,
      };
      const cacheKeyInput = buildTaxCacheKeyInput({
        chainId: input.chainId,
        targetToken,
        account: input.account,
        handlerAddress,
        simulationMode: 'paired-route',
        routeContextHash: prepared.buyQuote.route.routeHash,
        buyRouteHash: prepared.buyQuote.route.routeHash,
        sellRouteHash: prepared.sellQuote.route.routeHash,
      });
      requests.push({
        targetToken,
        simulationMode: 'paired-route',
        request,
        cacheKey: buildHandlerTaxResultCacheKey(cacheKeyInput),
        cacheKeyInput,
      });
      continue;
    }
    const routeClassification = prepared?.buyQuote.ok && prepared.buyQuote.amountOut > 0n
      ? inspectHandlerTaxBuyRoute(prepared.buyQuote.route, baseToken, address)
      : { family: 'unsupported', independentProtocolTypes: [] } as const;
    if (
      prepared
      && routeClassification.family === 'independent-route-candidate'
      && handlerSupportsIndependentTaxProtocols(
        input.chainId,
        routeClassification.independentProtocolTypes,
      )
    ) {
      fallbackReasonCounts['scoped-independent-route'] =
        (fallbackReasonCounts['scoped-independent-route'] ?? 0) + 1;
      const cacheKeyInput = buildTaxCacheKeyInput({
        chainId: input.chainId,
        targetToken,
        account: input.account,
        handlerAddress,
        simulationMode: 'independent-route',
        routeContextHash: prepared.buyQuote.route.routeHash,
      });
      requests.push({
        targetToken,
        simulationMode: 'independent-route',
        request: base,
        cacheKey: buildHandlerTaxResultCacheKey(cacheKeyInput),
        cacheKeyInput,
      });
      continue;
    }
    const reason = prepared ? 'incomplete-or-invalid-routes' : 'missing-prepared-routes';
    fallbackReasonCounts[reason] = (fallbackReasonCounts[reason] ?? 0) + 1;
    if (requiresPreparedRoutes || !handlerAllowsUnscopedIndependentTax(input.chainId)) {
      unavailable[address] = unavailableHandlerTaxResult();
      continue;
    }
    const cacheKeyInput = buildTaxCacheKeyInput({
      chainId: input.chainId,
      targetToken,
      account: input.account,
      handlerAddress,
      simulationMode: 'independent-route',
      routeContextHash: 'handler-internal-unscoped',
    });
    requests.push({
      targetToken,
      simulationMode: 'independent-route',
      request: base,
      cacheKey: buildHandlerTaxResultCacheKey(cacheKeyInput),
      cacheKeyInput,
    });
  }
  const output: Record<string, HandlerTaxResult> = { ...unavailable };
  const requestsToStart: HandlerTaxBatchRequest[] = [];
  const awaited: Array<Promise<void>> = [];
  const staleRefreshes: Array<Promise<void>> = [];

  await Promise.all(requests.map((request) => hydrateHandlerTaxResultCache(request.cacheKeyInput)));

  for (const request of requests) {
    const address = request.targetToken.address.toLowerCase();
    const cached = readHandlerTaxResultCache(input.chainId, request.cacheKey);
    if (cached) {
      output[address] = withTaxEvidence(cached.result, request.simulationMode, cached.freshness, cached.readiness);
      if (__DEV_EVENT_LOG__) {
        logDevEvent('handler-tax', 'cache:hit', () => ({
          chainId: input.chainId,
          targetToken: address,
          simulationMode: request.simulationMode,
          freshness: cached.freshness,
          readiness: cached.readiness,
          refreshRequired: cached.shouldRefresh,
        }));
      }
      if (!cached.shouldRefresh) continue;
    }

    const existing = inFlightTaxes.get(request.cacheKey);
    if (!existing) requestsToStart.push(request);
    if (cached) {
      if (existing) {
        staleRefreshes.push(existing.then((result) => {
          input.onRefresh?.({ ...output, [address]: result });
        }));
      }
    } else if (existing) {
      awaited.push(existing.then((result) => {
        output[address] = result;
      }));
    }
  }

  if (requestsToStart.length) {
    const batchPromise = executeHandlerTaxBatch({
      chainId: input.chainId,
      account: input.account,
      client,
      handlerAddress,
      routeFi,
      requests: requestsToStart,
      fallbackReasonCounts,
      unavailableCount: Object.keys(unavailable).length,
    });
    for (const request of requestsToStart) {
      const address = request.targetToken.address.toLowerCase();
      const perRequest = batchPromise.then((results) => results[address] ?? withTaxEvidence(
        failedHandlerTaxResult(),
        request.simulationMode,
        'fresh',
      ));
      inFlightTaxes.set(request.cacheKey, perRequest);
      const clearInFlight = () => {
        if (inFlightTaxes.get(request.cacheKey) === perRequest) inFlightTaxes.delete(request.cacheKey);
      };
      perRequest.then(clearInFlight, clearInFlight);
      const wasStale = output[address]?.freshness === 'stale';
      if (wasStale) {
        staleRefreshes.push(perRequest.then((result) => {
          input.onRefresh?.({ ...output, [address]: result });
        }));
      } else {
        awaited.push(perRequest.then((result) => {
          output[address] = result;
        }));
      }
    }
  }

  await Promise.all(awaited);
  if (staleRefreshes.length) {
    const refreshPromise = Promise.all(staleRefreshes).then(() => {
      const refreshed: Record<string, HandlerTaxResult> = { ...output };
      for (const request of requests) {
        const result = readHandlerTaxResultCache(input.chainId, request.cacheKey)?.result;
        if (result) refreshed[request.targetToken.address.toLowerCase()] = withTaxEvidence(
          result,
          request.simulationMode,
          'fresh',
          'trusted-exact',
        );
      }
      return refreshed;
    });
    input.onRefreshPromise?.(refreshPromise);
    void refreshPromise.catch(() => undefined);
  }
  return output;
}

function withTaxEvidence(
  result: HandlerTaxResult,
  simulationMode: HandlerTaxSimulationMode,
  freshness: 'fresh' | 'stale',
  readiness: HandlerTaxResult['readiness'] = freshness === 'fresh' ? 'trusted-exact' : 'bootstrap',
): HandlerTaxResult {
  return {
    ...result,
    simulationMode,
    freshness,
    readiness: hasMeasuredHandlerTaxEvidence(result) ? readiness : undefined,
  };
}

function buildTaxCacheKeyInput(input: {
  chainId: number;
  targetToken: Token;
  account?: Address;
  handlerAddress: Address;
  simulationMode: HandlerTaxSimulationMode;
  routeContextHash: string;
  buyRouteHash?: string;
  sellRouteHash?: string;
}): HandlerTaxResultCacheKeyInput {
  const config = getRouteFiOnchainConfig(input.chainId);
  const handler = getHandlerCapabilities(input.chainId);
  const configVersion = config.enabled
    ? [
        handler?.schemaVersion ?? 'handler-unconfigured',
        getChain(input.chainId).feeConfigVersion,
        config.contracts.quoteEngine.toLowerCase(),
        config.contracts.swapExecutor.toLowerCase(),
        config.defaultSlippageBps,
      ].join(':')
    : 'disabled';
  return {
    ...input,
    targetToken: normalizeAddress(input.targetToken.address),
    effectiveAccount: normalizeAddress(input.account ?? ZERO_ADDRESS),
    configVersion,
    sampleAmount: getHandlerTaxSampleWei(input.chainId) ?? 0n,
    transferBps: TAX_TRANSFER_BPS,
    transferProbe: HANDLER_TAX_TRANSFER_PROBE_ADDRESS,
    flags: TAX_FLAGS,
  };
}

async function executeHandlerTaxBatch(input: {
  chainId: number;
  account?: Address;
  client: HandlerTaxClient;
  handlerAddress: Address;
  routeFi: HandlerRouteFiContracts;
  requests: HandlerTaxBatchRequest[];
  fallbackReasonCounts: Record<string, number>;
  unavailableCount: number;
}): Promise<Record<string, HandlerTaxResult>> {
  const startedAt = now();
  const sampleAmount = getHandlerTaxSampleWei(input.chainId) ?? 0n;
  if (__DEV_EVENT_LOG__) {
    logDevEvent('handler-tax', 'simulate:start', () => ({
      chainId: input.chainId,
      targetTokens: input.requests.map(({ targetToken }) => targetToken.address),
      sampleValueWei: sampleAmount.toString(),
      routedCount: input.requests.filter((request) => request.simulationMode === 'paired-route').length,
      internalCount: input.requests.filter((request) => request.simulationMode === 'independent-route').length,
      unavailableCount: input.unavailableCount,
      fallbackReasonCounts: input.fallbackReasonCounts,
    }));
  }
  const rawResults = await valueMulticall({
    chainId: input.chainId,
    client: input.client,
    account: input.account,
    calls: input.requests.map((item) => ({
      target: input.handlerAddress,
      allowFailure: true,
      value: HANDLER_TAX_CALL_VALUE_WEI,
      callData: item.simulationMode === 'paired-route'
        ? encodeFunctionData({
            abi: handlerTaxAbi,
            functionName: 'simulateTokenTaxesWithRoutes',
            args: [input.routeFi, item.request],
          })
        : encodeFunctionData({
            abi: handlerTaxAbi,
            functionName: 'simulateTokenTaxes',
            args: [input.routeFi, item.request],
          }),
    })),
  });
  const output: Record<string, HandlerTaxResult> = {};
  input.requests.forEach((request, index) => {
    const rawResult = rawResults[index];
    const decoded = rawResult && !rawResult.success ? decodeTaxSimulationData(rawResult.returnData) : undefined;
    const result = withTaxEvidence(
      decoded ? normalizeTaxResult(decoded) : failedHandlerTaxResult(),
      request.simulationMode,
      'fresh',
    );
    const address = request.targetToken.address.toLowerCase();
    output[address] = result;
    writeHandlerTaxResultCache({
      keyInput: request.cacheKeyInput,
      key: request.cacheKey,
      result,
    });
  });
  if (__DEV_EVENT_LOG__) {
    logDevEvent('handler-tax', 'simulate:end', () => ({
      chainId: input.chainId,
      targetTokens: input.requests.map(({ targetToken }) => targetToken.address),
      sampleValueWei: sampleAmount.toString(),
      successCount: Object.values(output).filter((result) => result.status === 'success').length,
      failureCount: Object.values(output).filter((result) => result.status !== 'success').length,
      durationMs: Math.round(now() - startedAt),
    }));
  }
  return output;
}

async function loadHandlerTokenTax(input: {
  chainId: number;
  targetToken: Token;
  account?: Address;
  client?: HandlerTaxClient;
  routeFi: HandlerRouteFiContracts;
}): Promise<HandlerTaxResult> {
  const handlerAddress = getHandlerAddress(input.chainId);
  if (!handlerAddress || !handlerAllowsUnscopedIndependentTax(input.chainId)) {
    return unavailableHandlerTaxResult();
  }

  const client = input.client ?? createHandlerPublicClient(input.chainId);
  const request = buildHandlerTaxSimulationRequest({
    chainId: input.chainId,
    targetToken: input.targetToken,
  });
  const data = encodeFunctionData({
    abi: handlerTaxAbi,
    functionName: 'simulateTokenTaxes',
    args: [input.routeFi, request],
  });

  const startedAt = now();
  const sampleAmount = getHandlerTaxSampleWei(input.chainId) ?? 0n;
  if (__DEV_EVENT_LOG__) {
    logDevEvent('handler-tax', 'simulate:start', () => ({
      chainId: input.chainId,
      targetTokens: [input.targetToken.address],
      sampleValueWei: sampleAmount.toString(),
      routedCount: 0,
      internalCount: 1,
      fallbackReasonCounts: { 'single-token-internal': 1 },
    }));
  }
  try {
    // simulateTokenTaxes 是 non-view/payable，但这里只能走 eth_call；msg.value=0 时使用 Handler 预充值余额。
    await client.call({ to: handlerAddress, data, value: HANDLER_TAX_CALL_VALUE_WEI, account: input.account });
    if (__DEV_EVENT_LOG__) {
      logDevEvent('handler-tax', 'simulate:end', () => ({
        chainId: input.chainId,
        targetTokens: [input.targetToken.address],
        sampleValueWei: sampleAmount.toString(),
        status: 'failed',
        durationMs: Math.round(now() - startedAt),
      }));
    }
    return failedHandlerTaxResult();
  } catch (error) {
    const decoded = decodeTaxSimulationError(error);
    const result = decoded ? normalizeTaxResult(decoded) : failedHandlerTaxResult();
    if (__DEV_EVENT_LOG__) {
      logDevEvent('handler-tax', 'simulate:end', () => ({
        chainId: input.chainId,
        targetTokens: [input.targetToken.address],
        sampleValueWei: sampleAmount.toString(),
        status: result.status,
        durationMs: Math.round(now() - startedAt),
      }));
    }
    return result;
  }
}

export function decodeTaxSimulationError(error: unknown): HandlerTaxSimulationResult | undefined {
  const data = extractHexData(error);
  if (!data) return undefined;
  return decodeTaxSimulationData(data);
}

function decodeTaxSimulationData(data: Hex): HandlerTaxSimulationResult | undefined {
  try {
    const decoded = decodeErrorResult({
      abi: handlerTaxAbi,
      data,
    });
    if (decoded.errorName !== 'TaxSimulationResult') return undefined;
    const [statusBits, failedStage, expectedBuyOut, actualBuyOut, expectedSellOut, actualSellOut, transferSent, transferReceived] =
      decoded.args as readonly [number, number, bigint, bigint, bigint, bigint, bigint, bigint];
    return {
      statusBits,
      failedStage,
      expectedBuyOut,
      actualBuyOut,
      expectedSellOut,
      actualSellOut,
      transferSent,
      transferReceived,
    };
  } catch {
    return undefined;
  }
}

function extractHexData(error: unknown): Hex | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const maybe = error as { data?: unknown; cause?: unknown };
  if (typeof maybe.data === 'string' && maybe.data.startsWith('0x')) return maybe.data as Hex;
  if (maybe.data && typeof maybe.data === 'object') {
    const nested = maybe.data as { data?: unknown };
    if (typeof nested.data === 'string' && nested.data.startsWith('0x')) return nested.data as Hex;
  }
  return extractHexData(maybe.cause);
}

function normalizeTaxResult(raw: HandlerTaxSimulationResult): HandlerTaxResult {
  return {
    status: raw.statusBits > 0 && raw.failedStage === 0 ? 'success' : 'failed',
    buyTaxBps: raw.statusBits & TAX_BUY ? calculateTaxBps(raw.expectedBuyOut, raw.actualBuyOut) : null,
    sellTaxBps: raw.statusBits & TAX_SELL ? calculateTaxBps(raw.expectedSellOut, raw.actualSellOut) : null,
    transferTaxBps: raw.statusBits & TAX_TRANSFER ? calculateTaxBps(raw.transferSent, raw.transferReceived) : null,
    failedStage: raw.failedStage,
    statusBits: raw.statusBits,
  };
}

function calculateTaxBps(expected: bigint, actual: bigint): number | null {
  if (expected <= 0n) return null;
  if (actual >= expected) return 0;
  const taxAmount = expected - actual;
  return Number((taxAmount * 10_000n + expected - 1n) / expected);
}
