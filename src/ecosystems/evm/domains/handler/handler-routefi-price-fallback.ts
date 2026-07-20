import { decodeFunctionResult, encodeFunctionData, formatUnits } from 'viem';
import { getChain } from '../../config/chains';
import { QUOTE_ENGINE_ABI } from '../routefi/onchain/abi';
import { getRouteFiOnchainConfig } from '../routefi/onchain/config';
import { callRouteFiRpcWithFailover } from '../routefi/onchain/quote-rpc-client';
import type { RouteFiOnchainQuoteResult } from '../routefi/onchain/types';
import type { Token } from '../routefi/types';

const FALLBACK_PROBE_USD_MICROS = 10_000_000n;
const FALLBACK_PRICE_TTL_MS = 5_000;
const FALLBACK_UNAVAILABLE_TTL_MS = 15_000;

interface FallbackPriceCacheEntry {
  expiresAt: number;
  price?: number;
}

const fallbackPriceCache = new Map<string, FallbackPriceCacheEntry>();
const fallbackPriceInFlight = new Map<string, Promise<number | undefined>>();
const referenceUsdPriceInFlight = new Map<number, Promise<number | undefined>>();

function fallbackPriceKey(chainId: number, tokenAddress: string): string {
  return `${chainId}:${tokenAddress.toLowerCase()}`;
}

function readCachedFallbackPrice(key: string): FallbackPriceCacheEntry | undefined {
  const cached = fallbackPriceCache.get(key);
  if (!cached) return undefined;
  if (cached.expiresAt > Date.now()) return cached;
  fallbackPriceCache.delete(key);
  return undefined;
}

function buildProbeAmount(referenceUsdPrice: number): bigint | undefined {
  const referenceUsdMicros = BigInt(Math.round(referenceUsdPrice * 1_000_000));
  if (referenceUsdMicros <= 0n) return undefined;
  return (FALLBACK_PROBE_USD_MICROS * 10n ** 18n) / referenceUsdMicros;
}

async function readFallbackPrice(input: {
  chainId: number;
  token: Token;
  referenceUsdPrice: number;
}): Promise<number | undefined> {
  const config = getRouteFiOnchainConfig(input.chainId);
  const wrappedNative = getChain(input.chainId).wrappedNative;
  const amountIn = buildProbeAmount(input.referenceUsdPrice);
  if (!config.enabled || !wrappedNative || !amountIn) return undefined;
  const data = encodeFunctionData({
    abi: QUOTE_ENGINE_ABI,
    functionName: 'quoteBestExactInput',
    args: [{
      tokenIn: wrappedNative.address,
      tokenOut: input.token.address,
      amountIn,
      amountOut: 0n,
      feeMode: 0,
    }, config.defaultSlippageBps],
  });
  const response = await callRouteFiRpcWithFailover(input.chainId, {
    to: config.contracts.quoteEngine,
    data,
  }, { recordLatency: false });
  if (!response.data) return undefined;
  const quote = decodeFunctionResult({
    abi: QUOTE_ENGINE_ABI,
    functionName: 'quoteBestExactInput',
    data: response.data,
  }) as RouteFiOnchainQuoteResult;
  if (!quote.ok || !quote.route.legs.length || quote.amountOut <= 0n) return undefined;
  const quotedAmountIn = quote.amountIn > 0n ? quote.amountIn : amountIn;
  const feeToken = quote.feeToken.toLowerCase();
  const nativeFeeFromInput = (feeToken === wrappedNative.address.toLowerCase() || feeToken === '0x0000000000000000000000000000000000000000')
    && quote.feeAmount > 0n
    && quote.feeAmount < quotedAmountIn;
  const effectiveAmountIn = nativeFeeFromInput ? quotedAmountIn - quote.feeAmount : quotedAmountIn;
  const nativeAmount = Number(formatUnits(effectiveAmountIn, 18));
  const tokenAmount = Number(formatUnits(quote.amountOut, input.token.decimals));
  if (!Number.isFinite(nativeAmount) || nativeAmount <= 0 || !Number.isFinite(tokenAmount) || tokenAmount <= 0) {
    return undefined;
  }
  const price = input.referenceUsdPrice * nativeAmount / tokenAmount;
  return Number.isFinite(price) && price > 0 ? price : undefined;
}

async function recoverTokenPrice(input: {
  chainId: number;
  token: Token;
  referenceUsdPrice: number;
}): Promise<number | undefined> {
  const key = fallbackPriceKey(input.chainId, input.token.address);
  const cached = readCachedFallbackPrice(key);
  if (cached) return cached.price;
  const existing = fallbackPriceInFlight.get(key);
  if (existing) return existing;
  const request = readFallbackPrice(input)
    .then((price) => {
      fallbackPriceCache.set(key, {
        expiresAt: Date.now() + (price === undefined ? FALLBACK_UNAVAILABLE_TTL_MS : FALLBACK_PRICE_TTL_MS),
        price,
      });
      return price;
    })
    .catch(() => undefined)
    .finally(() => fallbackPriceInFlight.delete(key));
  fallbackPriceInFlight.set(key, request);
  return request;
}

export async function recoverHandlerRouteFiPrices(input: {
  chainId: number;
  tokens: readonly Token[];
  referenceUsdPrice?: number;
  loadReferenceUsdPrice?: () => Promise<number | undefined>;
}): Promise<Record<string, number>> {
  const output: Record<string, number> = {};
  const unresolvedTokens = input.tokens.filter((token) => {
    const cached = readCachedFallbackPrice(fallbackPriceKey(input.chainId, token.address));
    if (!cached) return true;
    if (cached.price !== undefined) output[token.address.toLowerCase()] = cached.price;
    return false;
  });
  if (!unresolvedTokens.length) return output;
  let referenceUsdPrice = input.referenceUsdPrice;
  if (referenceUsdPrice === undefined && input.loadReferenceUsdPrice) {
    const existingReference = referenceUsdPriceInFlight.get(input.chainId);
    if (existingReference) referenceUsdPrice = await existingReference;
    else {
      const referenceRequest = input.loadReferenceUsdPrice()
        .catch(() => undefined)
        .finally(() => referenceUsdPriceInFlight.delete(input.chainId));
      referenceUsdPriceInFlight.set(input.chainId, referenceRequest);
      referenceUsdPrice = await referenceRequest;
    }
  }
  if (referenceUsdPrice === undefined) return output;
  for (const token of unresolvedTokens) {
    const price = await recoverTokenPrice({
      chainId: input.chainId,
      token,
      referenceUsdPrice,
    });
    if (price !== undefined) output[token.address.toLowerCase()] = price;
  }
  return output;
}

export function clearHandlerRouteFiPriceFallbackStateForTests(): void {
  fallbackPriceCache.clear();
  fallbackPriceInFlight.clear();
  referenceUsdPriceInFlight.clear();
}
