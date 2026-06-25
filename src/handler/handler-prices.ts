import { decodeFunctionResult, encodeFunctionData, formatUnits, type Hex } from 'viem';
import { ZERO_ADDRESS } from '../config/chains';
import type { Token } from '../routefi/types';
import { handlerAbi } from './handler-abi';
import { getHandlerAddress, isHandlerSupportedChain } from './handler-config';
import { detectHandlerPoolTypes, handlerPriceKindFromPoolKind } from './handler-pool-types';
import type { HandlerPoolKind, HandlerPriceRequest } from './handler-types';
import { queueReadMulticall } from '../rpc/read-multicall';

type HandlerPriceClient = {
  call(input: { to: `0x${string}`; data: Hex }): Promise<{ data?: Hex }>;
};

const inFlightPrices = new Map<string, Promise<Record<string, number>>>();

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
  if (!handlerAddress) return {};

  const uniqueTokens = Array.from(
    new Map(input.tokens.map((token) => [token.address.toLowerCase(), token])).values(),
  );
  const poolKinds = input.poolKinds ?? await detectHandlerPoolTypes({
    chainId: input.chainId,
    tokens: uniqueTokens.map((token) => token.address),
  });
  const requests = buildHandlerPriceRequests(uniqueTokens, poolKinds);
  if (!requests.length) return {};

  const data = encodeFunctionData({
    abi: handlerAbi,
    functionName: 'getTokenPrices',
    args: [requests],
  });

  const responseData = input.client
    ? (await input.client.call({ to: handlerAddress, data })).data
    : (await queueReadMulticall({ chainId: input.chainId, target: handlerAddress, callData: data })).returnData;
  if (!responseData || responseData === '0x') return {};
  const decoded = decodeFunctionResult({
    abi: handlerAbi,
    functionName: 'getTokenPrices',
    data: responseData,
  }) as readonly bigint[];

  const output: Record<string, number> = {};
  uniqueTokens.forEach((token, index) => {
    const price = decodeUsdX18(decoded[index] ?? 0n);
    if (price !== undefined) output[token.address.toLowerCase()] = price;
  });
  return output;
}
