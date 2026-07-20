import { decodeFunctionResult, encodeFunctionData, formatUnits, type Hex } from 'viem';
import { ZERO_ADDRESS } from '../../config/chains';
import { logDevEvent } from '../../../../shared/debug/dev-event-log';
import type { Token } from '../routefi/types';
import { handlerPriceAbi } from './handler-price-abi';
import { getHandlerAddress, getHandlerRouteFiContracts, isHandlerSupportedChain } from './handler-config';
import { detectHandlerPoolTypes, handlerPriceKindFromPoolKind } from './handler-pool-types';
import type { HandlerPoolKind, HandlerPriceRequest } from './handler-types';
import { queueReadMulticall } from '../rpc/read-multicall';
import type { AggregateReadItem } from '../rpc/aggregate-read-plan';

type HandlerPriceClient = {
  call(input: { to: `0x${string}`; data: Hex }): Promise<{ data?: Hex }>;
};

const inFlightPrices = new Map<string, Promise<Record<string, number>>>();

function now(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
}

function normalizeAddress(address: string): `0x${string}` {
  return address.toLowerCase() as `0x${string}`;
}

function requestKey(
  chainId: number,
  tokens: readonly Token[],
  poolKinds: Record<string, HandlerPoolKind> | undefined,
): string {
  const tokenPart = tokens.map((token) => token.address.toLowerCase()).sort().join(',');
  const kindPart = poolKinds
    ? Object.entries(poolKinds)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([address, kind]) => `${address.toLowerCase()}:${kind}`)
      .join(',')
    : 'auto';
  return `${chainId}:${tokenPart}:${kindPart}`;
}

function decodeUsdX18(value: bigint): number | undefined {
  if (value <= 0n) return undefined;
  const parsed = Number(formatUnits(value, 18));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

export function decodeHandlerTokenPrices(input: {
  tokens: readonly Token[];
  returnData: Hex;
}): Record<string, number> {
  const decoded = decodeFunctionResult({
    abi: handlerPriceAbi,
    functionName: 'getTokenPrices',
    data: input.returnData,
  }) as readonly bigint[];
  const output: Record<string, number> = {};
  input.tokens.forEach((token, index) => {
    const price = decodeUsdX18(decoded[index] ?? 0n);
    if (price !== undefined) output[token.address.toLowerCase()] = price;
  });
  return output;
}

export function clearHandlerPriceState(): void {
  inFlightPrices.clear();
}

export function buildHandlerPriceRequests(
  tokens: readonly Token[],
  poolKinds: Record<string, HandlerPoolKind>,
): HandlerPriceRequest[] {
  return tokens.map((token) => {
    const address = normalizeAddress(token.address);
    const kind = poolKinds[address] ?? (address === ZERO_ADDRESS ? 'routefi' : 'routefi');
    return {
      kind: handlerPriceKindFromPoolKind(kind),
      token: address,
    };
  });
}

export function buildHandlerPriceReadItem(input: {
  chainId: number;
  tokens: readonly Token[];
  poolKinds: Record<string, HandlerPoolKind>;
  id?: string;
  allowFailure?: boolean;
}): AggregateReadItem<Record<string, number>> | undefined {
  const handlerAddress = getHandlerAddress(input.chainId);
  const routeFi = getHandlerRouteFiContracts(input.chainId);
  if (!handlerAddress || !routeFi || !isHandlerSupportedChain(input.chainId) || !input.tokens.length) return undefined;
  const uniqueTokens = Array.from(
    new Map(input.tokens.map((token) => [token.address.toLowerCase(), token])).values(),
  );
  const requests = buildHandlerPriceRequests(uniqueTokens, input.poolKinds);
  if (!requests.length) return undefined;
  return {
    id: input.id ?? 'handler.price',
    target: handlerAddress,
    allowFailure: input.allowFailure ?? true,
    callData: encodeFunctionData({
      abi: handlerPriceAbi,
      functionName: 'getTokenPrices',
      args: [routeFi, requests],
    }),
    decode: (returnData) => decodeHandlerTokenPrices({ tokens: uniqueTokens, returnData }),
  };
}

export async function getHandlerTokenPrices(input: {
  chainId: number;
  tokens: readonly Token[];
  client?: HandlerPriceClient;
  poolKinds?: Record<string, HandlerPoolKind>;
}): Promise<Record<string, number>> {
  if (!isHandlerSupportedChain(input.chainId) || input.tokens.length === 0) return {};
  const key = requestKey(input.chainId, input.tokens, input.poolKinds);
  const existing = inFlightPrices.get(key);
  if (existing) return existing;

  const request = loadHandlerTokenPrices(input);
  inFlightPrices.set(key, request);
  request.then(
    () => inFlightPrices.delete(key),
    () => inFlightPrices.delete(key),
  );
  return request;
}

async function loadHandlerTokenPrices(input: {
  chainId: number;
  tokens: readonly Token[];
  client?: HandlerPriceClient;
  poolKinds?: Record<string, HandlerPoolKind>;
}): Promise<Record<string, number>> {
  const handlerAddress = getHandlerAddress(input.chainId);
  const routeFi = getHandlerRouteFiContracts(input.chainId);
  if (!handlerAddress || !routeFi) return {};

  const uniqueTokens = Array.from(
    new Map(input.tokens.map((token) => [token.address.toLowerCase(), token])).values(),
  );
  const poolKinds = input.poolKinds ?? await detectHandlerPoolTypes({
    chainId: input.chainId,
    tokens: uniqueTokens.map((token) => token.address),
  });
  const requests = buildHandlerPriceRequests(uniqueTokens, poolKinds);
  if (!requests.length) return {};

  const startedAt = now();
  if (__DEV_EVENT_LOG__) {
    logDevEvent('handler-price', 'prices:start', () => ({
      chainId: input.chainId,
      tokens: uniqueTokens.map((token) => token.address),
      poolKinds,
    }));
  }
  const data = encodeFunctionData({
    abi: handlerPriceAbi,
    functionName: 'getTokenPrices',
    args: [routeFi, requests],
  });

  const responseData = input.client
    ? (await input.client.call({ to: handlerAddress, data })).data
    : (await queueReadMulticall({ chainId: input.chainId, target: handlerAddress, callData: data })).returnData;
  if (!responseData || responseData === '0x') return {};
  const output = decodeHandlerTokenPrices({ tokens: uniqueTokens, returnData: responseData });
  if (__DEV_EVENT_LOG__) {
    logDevEvent('handler-price', 'prices:end', () => ({
      chainId: input.chainId,
      tokens: uniqueTokens.map((token) => token.address),
      poolKinds,
      priceCount: Object.keys(output).length,
      durationMs: Math.round(now() - startedAt),
    }));
  }
  return output;
}
