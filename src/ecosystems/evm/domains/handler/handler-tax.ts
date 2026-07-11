import { decodeErrorResult, encodeFunctionData, type Hex } from 'viem';
import { ZERO_ADDRESS } from '../../config/chains';
import { logDevEvent } from '../../../../shared/debug/dev-event-log';
import { FeeMode } from '../routefi/onchain/types';
import type { Address, Token } from '../routefi/types';
import { valueMulticall } from '../rpc/value-multicall';
import { handlerTaxAbi } from './handler-tax-abi';
import { createHandlerPublicClient } from './handler-client';
import {
  getHandlerAddress,
  HANDLER_TAX_MIN_OUT,
  HANDLER_TAX_SAMPLE_WEI,
  HANDLER_TAX_TRANSFER_PROBE_ADDRESS,
} from './handler-config';
import { quoteHandlerTaxBuyExpectedOut, type HandlerTaxQuoteClient } from './handler-tax-quotes';
import {
  failedHandlerTaxResult,
  isHandlerTaxExcludedToken,
  resolveHandlerTaxTargetToken,
  unavailableHandlerTaxResult,
  type HandlerTaxResult,
} from './handler-tax-rules';
import type { HandlerPreparedTaxRoutes, HandlerTaxSimulationRequest, HandlerTaxSimulationResult } from './handler-types';

export {
  combinePairTax,
  commonTokenTaxResult,
  isHandlerTaxExcludedToken,
  resolveHandlerTaxTargetToken,
} from './handler-tax-rules';
export type { HandlerPairTaxInput, HandlerTaxResult } from './handler-tax-rules';

interface HandlerTaxClient extends HandlerTaxQuoteClient {
  call(input: { to: Address; data: Hex; value?: bigint; account?: Address }): Promise<{ data?: Hex }>;
}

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
}

export function buildHandlerTaxSimulationRequest(input: {
  chainId: number;
  targetToken: Token;
  buyExpectedOut: bigint;
  deadline?: bigint;
}): HandlerTaxSimulationRequest {
  const target = normalizeAddress(input.targetToken.address);
  return {
    buyParams: {
      tokenIn: ZERO_ADDRESS as Address,
      tokenOut: target,
      amountIn: HANDLER_TAX_SAMPLE_WEI,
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
    buyExpectedOut: input.buyExpectedOut,
    buyMinOut: HANDLER_TAX_MIN_OUT,
    sellExpectedOut: 0n,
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

  const cacheKey = `${input.chainId}:${targetToken.address.toLowerCase()}:${input.account ?? ''}`;
  const existing = inFlightTaxes.get(cacheKey);
  if (existing) return existing;

  const request = loadHandlerTokenTax({ ...input, targetToken });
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
}): Promise<Record<string, HandlerTaxResult>> {
  const handlerAddress = getHandlerAddress(input.chainId);
  if (!handlerAddress) return {};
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
  const preparedRequests = await Promise.all(
    uniqueTargets.map(async (targetToken) => {
      const address = targetToken.address.toLowerCase();
      const buyExpectedOut =
        input.preparedRoutesByToken?.[address]?.buyQuote.amountOut
        ?? (await quoteHandlerTaxBuyExpectedOut(input.chainId, targetToken, client));
      if (buyExpectedOut <= 0n) return { targetToken, request: undefined };
      return {
        targetToken,
        request: buildHandlerTaxSimulationRequest({
          chainId: input.chainId,
          targetToken,
          buyExpectedOut,
        }),
      };
    }),
  );
  const requests = preparedRequests.filter(
    (item): item is { targetToken: Token; request: HandlerTaxSimulationRequest } => Boolean(item.request),
  );
  if (!requests.length) {
    if (__DEV_EVENT_LOG__) {
      logDevEvent('handler-tax', 'simulate:skip', () => ({
        chainId: input.chainId,
        reason: 'no-buy-expected-out',
        targetTokens: uniqueTargets.map((token) => token.address),
      }));
    }
    return {};
  }

  const startedAt = now();
  if (__DEV_EVENT_LOG__) {
    logDevEvent('handler-tax', 'simulate:start', () => ({
      chainId: input.chainId,
      targetTokens: requests.map(({ targetToken }) => targetToken.address),
      sampleValueWei: HANDLER_TAX_SAMPLE_WEI.toString(),
      buyExpectedOutByToken: Object.fromEntries(
        requests.map(({ targetToken, request }) => [targetToken.address.toLowerCase(), request.buyExpectedOut.toString()]),
      ),
    }));
  }
  const results = await valueMulticall({
    chainId: input.chainId,
    client,
    account: input.account,
    calls: requests.map(({ request }) => ({
      target: handlerAddress,
      allowFailure: true,
      value: HANDLER_TAX_CALL_VALUE_WEI,
      callData: encodeFunctionData({
        abi: handlerTaxAbi,
        functionName: 'simulateTokenTaxes',
        args: [request],
      }),
    })),
  });

  const output: Record<string, HandlerTaxResult> = {};
  requests.forEach(({ targetToken }, index) => {
    const result = results[index];
    const decoded = result && !result.success ? decodeTaxSimulationData(result.returnData) : undefined;
    output[targetToken.address.toLowerCase()] = decoded ? normalizeTaxResult(decoded) : failedHandlerTaxResult();
  });
  if (__DEV_EVENT_LOG__) {
    logDevEvent('handler-tax', 'simulate:end', () => ({
      chainId: input.chainId,
      targetTokens: requests.map(({ targetToken }) => targetToken.address),
      sampleValueWei: HANDLER_TAX_SAMPLE_WEI.toString(),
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
}): Promise<HandlerTaxResult> {
  const handlerAddress = getHandlerAddress(input.chainId);
  if (!handlerAddress) return unavailableHandlerTaxResult();

  const client = input.client ?? createHandlerPublicClient(input.chainId);
  const buyExpectedOut = await quoteHandlerTaxBuyExpectedOut(input.chainId, input.targetToken, client);
  const request = buildHandlerTaxSimulationRequest({
    chainId: input.chainId,
    targetToken: input.targetToken,
    buyExpectedOut,
  });
  const data = encodeFunctionData({
    abi: handlerTaxAbi,
    functionName: 'simulateTokenTaxes',
    args: [request],
  });

  const startedAt = now();
  if (__DEV_EVENT_LOG__) {
    logDevEvent('handler-tax', 'simulate:start', () => ({
      chainId: input.chainId,
      targetTokens: [input.targetToken.address],
      sampleValueWei: HANDLER_TAX_SAMPLE_WEI.toString(),
      buyExpectedOutByToken: {
        [input.targetToken.address.toLowerCase()]: buyExpectedOut.toString(),
      },
    }));
  }
  try {
    // simulateTokenTaxes 是 non-view/payable，但这里只能走 eth_call；msg.value=0 时使用 Handler 预充值余额。
    await client.call({ to: handlerAddress, data, value: HANDLER_TAX_CALL_VALUE_WEI, account: input.account });
    if (__DEV_EVENT_LOG__) {
      logDevEvent('handler-tax', 'simulate:end', () => ({
        chainId: input.chainId,
        targetTokens: [input.targetToken.address],
        sampleValueWei: HANDLER_TAX_SAMPLE_WEI.toString(),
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
        sampleValueWei: HANDLER_TAX_SAMPLE_WEI.toString(),
        status: result.status,
        durationMs: Math.round(now() - startedAt),
      }));
    }
    return result;
  }
}

export { quoteHandlerTaxBuyExpectedOut } from './handler-tax-quotes';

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
  return Number(((expected - actual) * 10_000n) / expected);
}
