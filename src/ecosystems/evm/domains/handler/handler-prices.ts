import { decodeFunctionResult, encodeFunctionData, formatUnits, type Hex } from 'viem';
import { ZERO_ADDRESS } from '../../config/chains';
import { logDevEvent } from '../../../../shared/debug/dev-event-log';
import type { QuoteResult } from '../quotes/quote-source';
import type { Token } from '../routefi/types';
import { queueReadMulticall } from '../rpc/read-multicall';
import type { AggregateReadItem } from '../rpc/aggregate-read-plan';
import { handlerInternalAnchorPriceAbi } from './handler-internal-anchor-price-abi';
import { handlerLegacyScientificPriceAbi } from './handler-legacy-scientific-price-abi';
import { handlerPriceAbi } from './handler-price-abi';
import { handlerScientificPriceAbi } from './handler-scientific-price-abi';
import {
  getHandlerAddress,
  getHandlerRouteFiContracts,
  handlerSupportsInternalAnchorPrice,
  handlerSupportsLegacyPrice,
  handlerUsesScientificPrice,
  isHandlerSupportedChain,
} from './handler-config';
import { buildHandlerPriceContextKey } from './handler-price-context';
import {
  HandlerPriceKind,
  HandlerPriceStatus,
  type HandlerInternalAnchorPriceResult,
  type HandlerScientificPriceResult,
  type HandlerPoolKind,
  type HandlerPriceRequest,
} from './handler-types';

type HandlerPriceClient = {
  call(input: { to: `0x${string}`; data: Hex }): Promise<{ data?: Hex }>;
};

const inFlightPrices = new Map<string, Promise<Record<string, number>>>();

function now(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function normalizeAddress(address: string): `0x${string}` {
  return address.toLowerCase() as `0x${string}`;
}

function uniqueTokens(tokens: readonly Token[]): Token[] {
  return Array.from(
    new Map(tokens.map((token) => [token.address.toLowerCase(), token])).values(),
  );
}

function requestKey(input: {
  chainId: number;
  tokens: readonly Token[];
  poolKinds?: Record<string, HandlerPoolKind>;
  quoteResult?: QuoteResult;
}): string {
  const tokenPart = input.tokens
    .map((token) => token.address.toLowerCase())
    .sort()
    .join(',');
  const context = buildHandlerPriceContextKey(input.chainId, input.quoteResult);
  if (handlerSupportsInternalAnchorPrice(input.chainId)) {
    return `${input.chainId}:${tokenPart}:internal-anchor:${context}`;
  }
  const kindPart = input.poolKinds
    ? Object.entries(input.poolKinds)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([address, kind]) => `${address.toLowerCase()}:${kind}`)
      .join(',')
    : 'auto';
  return `${input.chainId}:${tokenPart}:${kindPart}:${context}`;
}

function decodeUsdX18(value: bigint): number | undefined {
  if (value <= 0n) return undefined;
  const parsed = Number(formatUnits(value, 18));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

export function decodeScientificUsdPrice(
  mantissa: bigint,
  exponent10: number,
): number | undefined {
  if (mantissa <= 0n || !Number.isInteger(exponent10)) return undefined;
  const parsed = Number(`${mantissa.toString()}e${exponent10}`);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function handlerPriceKindFromPoolKind(kind: HandlerPoolKind): HandlerPriceKind {
  if (kind === 'fourmeme') return HandlerPriceKind.FourMeme;
  if (kind === 'openfour') return HandlerPriceKind.OpenFour;
  if (kind === 'flap') return HandlerPriceKind.Flap;
  if (kind === 'cheese') return HandlerPriceKind.Cheese;
  return HandlerPriceKind.RouteFi;
}

function decodeHandlerTokenPrices(input: {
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

function decodeHandlerInternalAnchorPrices(input: {
  tokens: readonly Token[];
  returnData: Hex;
}): Record<string, number> {
  const decoded = decodeFunctionResult({
    abi: handlerInternalAnchorPriceAbi,
    functionName: 'getTokenPrices',
    data: input.returnData,
  }) as readonly HandlerInternalAnchorPriceResult[];
  const output: Record<string, number> = {};
  input.tokens.forEach((token, index) => {
    const result = decoded[index];
    if (Number(result?.status) !== HandlerPriceStatus.Ok) return;
    const price = decodeUsdX18(result?.priceUsdX18 ?? 0n);
    if (price !== undefined) output[token.address.toLowerCase()] = price;
  });
  return output;
}

function decodeHandlerScientificPrices(input: {
  tokens: readonly Token[];
  returnData: Hex;
  legacy?: boolean;
}): Record<string, number> {
  const decoded = decodeFunctionResult({
    abi: input.legacy
      ? handlerLegacyScientificPriceAbi
      : handlerScientificPriceAbi,
    functionName: 'getTokenPricesV2',
    data: input.returnData,
  }) as readonly HandlerScientificPriceResult[];
  const output: Record<string, number> = {};
  input.tokens.forEach((token, index) => {
    const result = decoded[index];
    if (Number(result?.status) !== HandlerPriceStatus.Ok) return;
    const price = decodeScientificUsdPrice(
      result?.priceUsdMantissa ?? 0n,
      Number(result?.priceUsdExponent10),
    );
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
  if (!handlerAddress || !routeFi || !handlerSupportsLegacyPrice(input.chainId) || !input.tokens.length) {
    return undefined;
  }
  const tokens = uniqueTokens(input.tokens);
  const requests = buildHandlerPriceRequests(tokens, input.poolKinds);
  if (!requests.length) return undefined;
  const scientificPrice = handlerUsesScientificPrice(input.chainId);
  return {
    id: input.id ?? 'handler.price',
    target: handlerAddress,
    allowFailure: input.allowFailure ?? true,
    callData: encodeFunctionData({
      abi: scientificPrice
        ? handlerLegacyScientificPriceAbi
        : handlerPriceAbi,
      functionName: scientificPrice ? 'getTokenPricesV2' : 'getTokenPrices',
      args: [routeFi, requests],
    }),
    decode: (returnData) => scientificPrice
      ? decodeHandlerScientificPrices({ tokens, returnData, legacy: true })
      : decodeHandlerTokenPrices({ tokens, returnData }),
  };
}

export async function getHandlerTokenPrices(input: {
  chainId: number;
  tokens: readonly Token[];
  client?: HandlerPriceClient;
  poolKinds?: Record<string, HandlerPoolKind>;
  quoteResult?: QuoteResult;
}): Promise<Record<string, number>> {
  if (!isHandlerSupportedChain(input.chainId) || input.tokens.length === 0) return {};
  const key = requestKey(input);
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
  quoteResult?: QuoteResult;
}): Promise<Record<string, number>> {
  if (handlerSupportsInternalAnchorPrice(input.chainId)) {
    return loadHandlerInternalAnchorTokenPrices(input);
  }
  if (!handlerSupportsLegacyPrice(input.chainId)) return {};
  const handlerAddress = getHandlerAddress(input.chainId);
  const routeFi = getHandlerRouteFiContracts(input.chainId);
  if (!handlerAddress || !routeFi) return {};

  const tokens = uniqueTokens(input.tokens);
  const poolKinds: Record<string, HandlerPoolKind> = input.poolKinds ?? await import('./handler-pool-types')
    .then(({ detectHandlerPoolTypes }) => detectHandlerPoolTypes({
      chainId: input.chainId,
      tokens: tokens.map((token) => token.address),
    }));
  const requests = buildHandlerPriceRequests(tokens, poolKinds);
  if (!requests.length) return {};

  const startedAt = now();
  if (__DEV_EVENT_LOG__) {
    logDevEvent('handler-price', 'prices:start', () => ({
      chainId: input.chainId,
      tokens: tokens.map((token) => token.address),
      poolKinds,
    }));
  }
  const data = encodeFunctionData({
    abi: handlerUsesScientificPrice(input.chainId)
      ? handlerLegacyScientificPriceAbi
      : handlerPriceAbi,
    functionName: handlerUsesScientificPrice(input.chainId)
      ? 'getTokenPricesV2'
      : 'getTokenPrices',
    args: [routeFi, requests],
  });
  const responseData = input.client
    ? (await input.client.call({ to: handlerAddress, data })).data
    : (await queueReadMulticall({
        chainId: input.chainId,
        target: handlerAddress,
        callData: data,
      })).returnData;
  if (!responseData || responseData === '0x') return {};
  const output = handlerUsesScientificPrice(input.chainId)
    ? decodeHandlerScientificPrices({
        tokens,
        returnData: responseData,
        legacy: true,
      })
    : decodeHandlerTokenPrices({ tokens, returnData: responseData });
  if (__DEV_EVENT_LOG__) {
    logDevEvent('handler-price', 'prices:end', () => ({
      chainId: input.chainId,
      tokens: tokens.map((token) => token.address),
      poolKinds,
      priceCount: Object.keys(output).length,
      durationMs: Math.round(now() - startedAt),
    }));
  }
  return output;
}

async function loadHandlerInternalAnchorTokenPrices(input: {
  chainId: number;
  tokens: readonly Token[];
  client?: HandlerPriceClient;
}): Promise<Record<string, number>> {
  const handlerAddress = getHandlerAddress(input.chainId);
  const routeFi = getHandlerRouteFiContracts(input.chainId);
  if (!handlerAddress || !routeFi) return {};
  const tokens = uniqueTokens(input.tokens);
  const scientificPrice = handlerUsesScientificPrice(input.chainId);
  const data = encodeFunctionData({
    abi: scientificPrice
      ? handlerScientificPriceAbi
      : handlerInternalAnchorPriceAbi,
    functionName: scientificPrice
      ? 'getTokenPricesV2'
      : 'getTokenPrices',
    args: [routeFi.quoteEngine, tokens.map((token) => normalizeAddress(token.address))],
  });
  const startedAt = now();
  if (__DEV_EVENT_LOG__) {
    logDevEvent('handler-price', 'internal-anchor:start', () => ({
      chainId: input.chainId,
      tokens: tokens.map((token) => token.address),
      schema: buildHandlerPriceContextKey(input.chainId),
    }));
  }
  const responseData = input.client
    ? (await input.client.call({ to: handlerAddress, data })).data
    : (await import('./handler-client')
        .then(({ createHandlerPublicClient }) =>
          createHandlerPublicClient(input.chainId).call({
            to: handlerAddress,
            data,
            batch: false,
          }))).data;
  if (!responseData || responseData === '0x') return {};
  const output = scientificPrice
    ? decodeHandlerScientificPrices({ tokens, returnData: responseData })
    : decodeHandlerInternalAnchorPrices({ tokens, returnData: responseData });
  if (__DEV_EVENT_LOG__) {
    logDevEvent('handler-price', 'internal-anchor:end', () => ({
      chainId: input.chainId,
      tokens: tokens.map((token) => token.address),
      schema: buildHandlerPriceContextKey(input.chainId),
      priceCount: Object.keys(output).length,
      durationMs: Math.round(now() - startedAt),
    }));
  }
  return output;
}
