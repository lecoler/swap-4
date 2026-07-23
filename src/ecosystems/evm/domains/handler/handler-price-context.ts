import type { QuoteResult } from '../quotes/quote-source';
import type { RouteFiOnchainRawQuote } from '../routefi/onchain/types';
import { getHandlerCapabilities } from './handler-config';

export function getRouteFiRawQuote(result: QuoteResult | undefined): RouteFiOnchainRawQuote | undefined {
  if (result?.sourceId !== 'routefi' || !result.raw || typeof result.raw !== 'object') return undefined;
  const raw = result.raw as Partial<RouteFiOnchainRawQuote>;
  if (!raw.quote?.ok || !raw.quote.route?.legs?.length) return undefined;
  return raw as RouteFiOnchainRawQuote;
}

export function buildHandlerPriceContextKey(
  chainId: number,
  quoteResult?: QuoteResult,
): string {
  const profile = getHandlerCapabilities(chainId);
  if (!profile) return 'handler-unconfigured';
  if (profile.priceMode === 'legacy') return profile.schemaVersion;
  const routeHash = getRouteFiRawQuote(quoteResult)?.quote.route.routeHash;
  return `${profile.schemaVersion}:${routeHash && !/^0x0{64}$/i.test(routeHash) ? routeHash.toLowerCase() : 'no-route'}`;
}
