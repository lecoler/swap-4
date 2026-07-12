import type { RouteFiOnchainQuoteResult } from '../routefi/onchain/types';
import type { Token } from '../routefi/types';
import type {
  HandlerTaxReverseRouteCache,
  HandlerTaxReverseRouteHashEntry,
} from './handler-types';

function cacheKey(chainId: number, buyRouteHash: `0x${string}`): string {
  return `${chainId}:${buyRouteHash.toLowerCase()}`;
}

export function createHandlerTaxReverseRouteCache(): HandlerTaxReverseRouteCache {
  return new Map();
}

export function getCachedHandlerTaxReverseRoute(
  cache: HandlerTaxReverseRouteCache,
  chainId: number,
  token: Token,
  buyQuote: RouteFiOnchainQuoteResult,
): HandlerTaxReverseRouteHashEntry | undefined {
  const cached = cache.get(cacheKey(chainId, buyQuote.route.routeHash));
  if (!cached) return undefined;
  return {
    token,
    buyQuote,
    reverseRoute: cached.reverseRoute,
    routeHash: cached.routeHash,
  };
}

export function setCachedHandlerTaxReverseRoute(
  cache: HandlerTaxReverseRouteCache,
  chainId: number,
  entry: HandlerTaxReverseRouteHashEntry,
): void {
  if (/^0x0{64}$/i.test(entry.routeHash)) return;
  cache.set(cacheKey(chainId, entry.buyQuote.route.routeHash), {
    reverseRoute: entry.reverseRoute,
    routeHash: entry.routeHash,
  });
}
