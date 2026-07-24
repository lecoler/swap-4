import { decodeFunctionResult, encodeFunctionData, formatUnits, type Hex } from 'viem';
import { getChain, ZERO_ADDRESS } from '../../config/chains';
import { logDevEvent } from '../../../../shared/debug/dev-event-log';
import type { QuoteResult } from '../quotes/quote-source';
import { FeeMode } from '../routefi/onchain/types';
import type { RouteFiOnchainRawQuote, RouteFiOnchainRoute } from '../routefi/onchain/types';
import type { Token } from '../routefi/types';
import { handlerPriceAbi } from './handler-price-abi';
import { handlerRouteAwarePriceAbi } from './handler-route-aware-price-abi';
import {
  getHandlerAddress,
  getHandlerRouteFiContracts,
  handlerSupportsLegacyPrice,
  handlerSupportsRouteAwarePrice,
  isHandlerSupportedChain,
} from './handler-config';
import { buildHandlerPriceContextKey, getRouteFiRawQuote } from './handler-price-context';
import { detectHandlerPoolTypes, handlerPriceKindFromPoolKind } from './handler-pool-types';
import {
  HandlerRouteAwarePriceStatus,
  type HandlerPoolKind,
  type HandlerPriceRequest,
  type HandlerRoutedPriceRequest,
  type HandlerRouteAwarePriceResult,
} from './handler-types';
import { queueReadMulticall } from '../rpc/read-multicall';
import type { AggregateReadItem } from '../rpc/aggregate-read-plan';

type HandlerPriceClient = {
  call(input: { to: `0x${string}`; data: Hex }): Promise<{ data?: Hex }>;
};

const inFlightPrices = new Map<string, Promise<Record<string, number>>>();
const ZERO_ROUTE_HASH = `0x${'0'.repeat(64)}` as const;
const EMPTY_ROUTE: RouteFiOnchainRoute = {
  legs: [],
  poolHopCount: 0,
  routeHash: ZERO_ROUTE_HASH,
};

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
  quoteResult: QuoteResult | undefined,
): string {
  const tokenPart = tokens.map((token) => token.address.toLowerCase()).sort().join(',');
  const kindPart = poolKinds
    ? Object.entries(poolKinds)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([address, kind]) => `${address.toLowerCase()}:${kind}`)
      .join(',')
    : 'auto';
  const raw = getRouteFiRawQuote(quoteResult);
  const quotePart = raw
    ? `${raw.quote.amountIn}:${raw.quote.requiredAmountIn}:${raw.quote.amountOut}`
    : 'no-quote';
  return `${chainId}:${tokenPart}:${kindPart}:${buildHandlerPriceContextKey(chainId, quoteResult)}:${quotePart}`;
}

function decodeUsdX18(value: bigint): number | undefined {
  if (value <= 0n) return undefined;
  const parsed = Number(formatUnits(value, 18));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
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
  if (!handlerAddress || !routeFi || !handlerSupportsLegacyPrice(input.chainId) || !input.tokens.length) return undefined;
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
  quoteResult?: QuoteResult;
}): Promise<Record<string, number>> {
  if (!isHandlerSupportedChain(input.chainId) || input.tokens.length === 0) return {};
  const key = requestKey(input.chainId, input.tokens, input.poolKinds, input.quoteResult);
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
  if (handlerSupportsRouteAwarePrice(input.chainId)) {
    return loadHandlerRouteAwareTokenPrices(input);
  }
  if (!handlerSupportsLegacyPrice(input.chainId)) return {};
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

async function loadHandlerRouteAwareTokenPrices(input: {
  chainId: number;
  tokens: readonly Token[];
  client?: HandlerPriceClient;
  quoteResult?: QuoteResult;
}): Promise<Record<string, number>> {
  const handlerAddress = getHandlerAddress(input.chainId);
  const routeFi = getHandlerRouteFiContracts(input.chainId);
  if (!handlerAddress || !routeFi) return {};
  const uniqueTokens = Array.from(
    new Map(input.tokens.map((token) => [token.address.toLowerCase(), token])).values(),
  );
  const requests = buildHandlerRouteAwarePriceRequests({
    chainId: input.chainId,
    tokens: uniqueTokens,
    quoteResult: input.quoteResult,
  });
  if (!requests.length) return {};
  const data = encodeFunctionData({
    abi: handlerRouteAwarePriceAbi,
    functionName: 'getTokenPricesWithRoutes',
    args: [routeFi, requests],
  });
  const startedAt = now();
  if (__DEV_EVENT_LOG__) {
    logDevEvent('handler-price', 'route-aware:start', () => ({
      chainId: input.chainId,
      tokens: requests.map((request) => request.token),
      routeContext: buildHandlerPriceContextKey(input.chainId, input.quoteResult),
    }));
  }
  const responseData = input.client
    ? (await input.client.call({ to: handlerAddress, data })).data
    : (await import('./handler-client')
        .then(({ createHandlerPublicClient }) =>
          createHandlerPublicClient(input.chainId).call({ to: handlerAddress, data, batch: false }))).data;
  if (!responseData || responseData === '0x') return {};
  const output = decodeHandlerRouteAwarePrices({ requests, returnData: responseData });
  if (__DEV_EVENT_LOG__) {
    logDevEvent('handler-price', 'route-aware:end', () => ({
      chainId: input.chainId,
      tokens: requests.map((request) => request.token),
      routeContext: buildHandlerPriceContextKey(input.chainId, input.quoteResult),
      priceCount: Object.keys(output).length,
      durationMs: Math.round(now() - startedAt),
    }));
  }
  return output;
}

function sameAddress(left: string | undefined, right: string | undefined): boolean {
  return Boolean(left && right && left.toLowerCase() === right.toLowerCase());
}

function sameAnchorAddress(address: string | undefined, wrappedNative: string): boolean {
  return sameAddress(address, ZERO_ADDRESS) || sameAddress(address, wrappedNative);
}

function buildNativeRouteAwarePriceRequest(token: `0x${string}`): HandlerRoutedPriceRequest {
  return {
    token,
    params: {
      tokenIn: ZERO_ADDRESS,
      tokenOut: token,
      amountIn: 0n,
      amountOut: 0n,
      feeMode: FeeMode.FROM_INPUT,
    },
    route: EMPTY_ROUTE,
    quotedAmountOut: 0n,
  };
}

function buildTokenRouteAwarePriceRequest(input: {
  chainId: number;
  token: Token;
  raw: RouteFiOnchainRawQuote | undefined;
}): HandlerRoutedPriceRequest | undefined {
  const wrappedNative = getChain(input.chainId).wrappedNative?.address;
  const token = normalizeAddress(input.token.address);
  if (!wrappedNative || !input.raw) return undefined;
  if (sameAddress(token, ZERO_ADDRESS) || sameAddress(token, wrappedNative)) {
    return buildNativeRouteAwarePriceRequest(token);
  }
  const { quote } = input.raw;
  const route = quote.route;
  const amountIn = quote.amountIn > 0n ? quote.amountIn : quote.requiredAmountIn;
  const firstToken = route.legs[0]?.tokenIn;
  const lastToken = route.legs[route.legs.length - 1]?.tokenOut;
  const anchorToToken = sameAnchorAddress(firstToken, wrappedNative)
    && sameAddress(lastToken, token)
    && sameAnchorAddress(input.raw.params.tokenIn, wrappedNative)
    && sameAddress(input.raw.params.tokenOut, token);
  const tokenToAnchor = sameAddress(firstToken, token)
    && sameAnchorAddress(lastToken, wrappedNative)
    && sameAddress(input.raw.params.tokenIn, token)
    && sameAnchorAddress(input.raw.params.tokenOut, wrappedNative);
  const feeMode = input.raw.params.feeMode;
  if (
    amountIn <= 0n
    || quote.amountOut <= 0n
    || /^0x0{64}$/i.test(route.routeHash)
    || (!anchorToToken && !tokenToAnchor)
    || (anchorToToken && feeMode !== FeeMode.FROM_INPUT)
    || (
      tokenToAnchor
      && feeMode !== FeeMode.FROM_INPUT
      && feeMode !== FeeMode.FROM_OUTPUT
    )
  ) return undefined;
  return {
    token,
    params: {
      tokenIn: anchorToToken ? wrappedNative : token,
      tokenOut: anchorToToken ? token : wrappedNative,
      amountIn,
      amountOut: 0n,
      feeMode,
    },
    route,
    quotedAmountOut: quote.amountOut,
  };
}

export function buildHandlerRouteAwarePriceRequests(input: {
  chainId: number;
  tokens: readonly Token[];
  quoteResult?: QuoteResult;
}): HandlerRoutedPriceRequest[] {
  const raw = getRouteFiRawQuote(input.quoteResult);
  return input.tokens.flatMap((token) => {
    const address = normalizeAddress(token.address);
    const wrappedNative = getChain(input.chainId).wrappedNative?.address;
    const request = sameAddress(address, ZERO_ADDRESS) || sameAddress(address, wrappedNative)
      ? buildNativeRouteAwarePriceRequest(address)
      : buildTokenRouteAwarePriceRequest({ chainId: input.chainId, token, raw });
    return request ? [request] : [];
  });
}

function decodeHandlerRouteAwarePrices(input: {
  requests: readonly HandlerRoutedPriceRequest[];
  returnData: Hex;
}): Record<string, number> {
  const decoded = decodeFunctionResult({
    abi: handlerRouteAwarePriceAbi,
    functionName: 'getTokenPricesWithRoutes',
    data: input.returnData,
  }) as readonly HandlerRouteAwarePriceResult[];
  const output: Record<string, number> = {};
  input.requests.forEach((request, index) => {
    const result = decoded[index];
    if (Number(result?.status) !== HandlerRouteAwarePriceStatus.Ok) return;
    const price = decodeUsdX18(result?.priceUsdX18 ?? 0n);
    if (price !== undefined) output[request.token.toLowerCase()] = price;
  });
  return output;
}
