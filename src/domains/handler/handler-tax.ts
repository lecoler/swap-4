import { decodeErrorResult, decodeFunctionResult, encodeFunctionData, type Hex } from 'viem';
import { ZERO_ADDRESS } from '../../config/chains';
import { logDevEvent } from '../../shared/debug/dev-event-log';
import { QUOTE_ENGINE_ABI } from '../routefi/onchain/abi';
import { getRouteFiOnchainConfig } from '../routefi/onchain/config';
import { isBaseToken } from '../routefi/onchain/fee-mode';
import { FeeMode } from '../routefi/onchain/types';
import type { Address, Token } from '../routefi/types';
import type { AggregateReadItem } from '../rpc/aggregate-read-plan';
import { valueMulticall } from '../rpc/value-multicall';
import { handlerAbi } from './handler-abi';
import { createHandlerPublicClient } from './handler-client';
import {
  getHandlerAddress,
  HANDLER_TAX_MIN_OUT,
  HANDLER_TAX_SAMPLE_WEI,
  isHandlerSupportedChain,
} from './handler-config';
import type { HandlerQuoteParams, HandlerTaxSimulationRequest, HandlerTaxSimulationResult } from './handler-types';

export interface HandlerTaxResult {
  status: 'success' | 'unavailable' | 'failed';
  buyTaxBps: number | null;
  sellTaxBps: number | null;
  transferTaxBps: number | null;
  failedStage: number;
  statusBits: number;
}

export interface HandlerPairTaxInput {
  tokenInTax: HandlerTaxResult;
  tokenOutTax: HandlerTaxResult;
}

interface HandlerTaxClient {
  call(input: { to: Address; data: Hex; value?: bigint; account?: Address }): Promise<{ data?: Hex }>;
  simulateContract?(input: {
    address: Address;
    abi: typeof QUOTE_ENGINE_ABI;
    functionName: 'quoteBestExactInput';
    args: readonly [HandlerQuoteParams, number];
  }): Promise<{ result: { ok: boolean; amountOut: bigint } }>;
}

const TAX_TRANSFER_BPS = 1000n;
const TAX_FLAGS = 1 | 2 | 4;
const inFlightTaxes = new Map<string, Promise<HandlerTaxResult>>();

function now(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
}

function normalizeAddress(address: string): Address {
  return address.toLowerCase() as Address;
}

function unavailable(): HandlerTaxResult {
  return {
    status: 'unavailable',
    buyTaxBps: null,
    sellTaxBps: null,
    transferTaxBps: null,
    failedStage: 0,
    statusBits: 0,
  };
}

function failed(): HandlerTaxResult {
  return {
    ...unavailable(),
    status: 'failed',
  };
}

export function commonTokenTaxResult(): HandlerTaxResult {
  return {
    status: 'success',
    buyTaxBps: 100,
    sellTaxBps: 100,
    transferTaxBps: 0,
    failedStage: 0,
    statusBits: 7,
  };
}

function addTaxBps(left: number | null, right: number | null): number | null {
  if (left === null || right === null) return null;
  return left + right;
}

export function combinePairTax(input: HandlerPairTaxInput): HandlerTaxResult {
  const failedStage = input.tokenInTax.failedStage || input.tokenOutTax.failedStage;
  const status =
    input.tokenInTax.status === 'failed' || input.tokenOutTax.status === 'failed'
      ? 'failed'
      : input.tokenInTax.status === 'unavailable' || input.tokenOutTax.status === 'unavailable'
        ? 'unavailable'
        : 'success';

  return {
    status,
    // 买入下币时，上币先卖出、下币再买入，UI 展示两侧损耗之和。
    buyTaxBps: addTaxBps(input.tokenInTax.sellTaxBps, input.tokenOutTax.buyTaxBps),
    // 卖出下币或反向理解时，对称展示上币买入和下币卖出的综合损耗。
    sellTaxBps: addTaxBps(input.tokenInTax.buyTaxBps, input.tokenOutTax.sellTaxBps),
    transferTaxBps: addTaxBps(input.tokenInTax.transferTaxBps, input.tokenOutTax.transferTaxBps),
    failedStage,
    statusBits: input.tokenInTax.statusBits | input.tokenOutTax.statusBits,
  };
}

export function clearHandlerTaxState(): void {
  inFlightTaxes.clear();
}

export function isHandlerTaxExcludedToken(token: Token | undefined): boolean {
  if (!token || !isHandlerSupportedChain(token.chainId)) return true;
  if (token.address.toLowerCase() === ZERO_ADDRESS) return true;
  if (isBaseToken(token.chainId, token.address)) return true;
  // BSC 常用稳定币不需要测税；USD1 不是 RouteFi base token，但同样属于展示侧稳定币。
  return ['USDT', 'USDC', 'USD1'].includes(token.symbol.toUpperCase());
}

export function resolveHandlerTaxTargetToken(input: {
  chainId: number;
  tokenIn?: Token;
  tokenOut?: Token;
}): Token | undefined {
  if (!isHandlerSupportedChain(input.chainId)) return undefined;
  if (input.tokenOut && !isHandlerTaxExcludedToken(input.tokenOut)) return input.tokenOut;
  if (input.tokenIn && !isHandlerTaxExcludedToken(input.tokenIn)) return input.tokenIn;
  return undefined;
}

export function buildHandlerTaxExpectedOutItem(input: {
  chainId: number;
  targetToken: Token;
  id?: string;
  allowFailure?: boolean;
}): AggregateReadItem<{ token: Token; expectedOut: bigint }> | undefined {
  if (isHandlerTaxExcludedToken(input.targetToken)) return undefined;
  const config = getRouteFiOnchainConfig(input.chainId);
  if (!config.enabled) return undefined;
  const target = normalizeAddress(input.targetToken.address);
  return {
    id: input.id ?? `handler.taxExpectedOut.${target}`,
    target: config.contracts.quoteEngine,
    allowFailure: input.allowFailure ?? true,
    callData: encodeFunctionData({
      abi: QUOTE_ENGINE_ABI,
      functionName: 'quoteBestExactInput',
      args: [
        {
          tokenIn: ZERO_ADDRESS as Address,
          tokenOut: target,
          amountIn: HANDLER_TAX_SAMPLE_WEI,
          amountOut: 0n,
          feeMode: FeeMode.FROM_INPUT,
        },
        config.defaultSlippageBps,
      ],
    }),
    decode: (returnData) => {
      const result = decodeFunctionResult({
        abi: QUOTE_ENGINE_ABI,
        functionName: 'quoteBestExactInput',
        data: returnData,
      }) as { ok: boolean; amountOut: bigint };
      return { token: input.targetToken, expectedOut: result.ok ? result.amountOut : 0n };
    },
  };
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
    transferProbe: ZERO_ADDRESS as Address,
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
  if (!targetToken || isHandlerTaxExcludedToken(targetToken)) return unavailable();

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
  buyExpectedOutByToken?: Record<string, bigint>;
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
        input.buyExpectedOutByToken?.[address] ?? (await quoteHandlerTaxBuyExpectedOut(input.chainId, targetToken, client));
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
      value: HANDLER_TAX_SAMPLE_WEI,
      callData: encodeFunctionData({
        abi: handlerAbi,
        functionName: 'simulateTokenTaxes',
        args: [request],
      }),
    })),
  });

  const output: Record<string, HandlerTaxResult> = {};
  requests.forEach(({ targetToken }, index) => {
    const result = results[index];
    const decoded = result && !result.success ? decodeTaxSimulationData(result.returnData) : undefined;
    output[targetToken.address.toLowerCase()] = decoded ? normalizeTaxResult(decoded) : failed();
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
  if (!handlerAddress) return unavailable();

  const client = input.client ?? createHandlerPublicClient(input.chainId);
  const buyExpectedOut = await quoteHandlerTaxBuyExpectedOut(input.chainId, input.targetToken, client);
  const request = buildHandlerTaxSimulationRequest({
    chainId: input.chainId,
    targetToken: input.targetToken,
    buyExpectedOut,
  });
  const data = encodeFunctionData({
    abi: handlerAbi,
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
    // simulateTokenTaxes 是 non-view/payable，但这里只能走 eth_call；显式传 0.001 BNB，暂不走合约预充值分支。
    await client.call({ to: handlerAddress, data, value: HANDLER_TAX_SAMPLE_WEI, account: input.account });
    if (__DEV_EVENT_LOG__) {
      logDevEvent('handler-tax', 'simulate:end', () => ({
        chainId: input.chainId,
        targetTokens: [input.targetToken.address],
        sampleValueWei: HANDLER_TAX_SAMPLE_WEI.toString(),
        status: 'failed',
        durationMs: Math.round(now() - startedAt),
      }));
    }
    return failed();
  } catch (error) {
    const decoded = decodeTaxSimulationError(error);
    const result = decoded ? normalizeTaxResult(decoded) : failed();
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

export async function quoteHandlerTaxBuyExpectedOut(
  chainId: number,
  targetToken: Token,
  client: HandlerTaxClient = createHandlerPublicClient(chainId),
): Promise<bigint> {
  const config = getRouteFiOnchainConfig(chainId);
  if (!config.enabled || !client.simulateContract) return 0n;
  try {
    const { result } = await client.simulateContract({
      address: config.contracts.quoteEngine,
      abi: QUOTE_ENGINE_ABI,
      functionName: 'quoteBestExactInput',
      args: [
        {
          tokenIn: ZERO_ADDRESS as Address,
          tokenOut: normalizeAddress(targetToken.address),
          amountIn: HANDLER_TAX_SAMPLE_WEI,
          amountOut: 0n,
          feeMode: FeeMode.FROM_INPUT,
        },
        config.defaultSlippageBps,
      ],
    });
    return result.ok ? result.amountOut : 0n;
  } catch {
    return 0n;
  }
}

export function decodeTaxSimulationError(error: unknown): HandlerTaxSimulationResult | undefined {
  const data = extractHexData(error);
  if (!data) return undefined;
  return decodeTaxSimulationData(data);
}

export function decodeTaxSimulationData(data: Hex): HandlerTaxSimulationResult | undefined {
  try {
    const decoded = decodeErrorResult({
      abi: handlerAbi,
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
    buyTaxBps: calculateTaxBps(raw.expectedBuyOut, raw.actualBuyOut),
    sellTaxBps: calculateTaxBps(raw.expectedSellOut, raw.actualSellOut),
    transferTaxBps: calculateTaxBps(raw.transferSent, raw.transferReceived),
    failedStage: raw.failedStage,
    statusBits: raw.statusBits,
  };
}

function calculateTaxBps(expected: bigint, actual: bigint): number | null {
  if (expected <= 0n) return null;
  if (actual >= expected) return 0;
  return Number(((expected - actual) * 10_000n) / expected);
}
