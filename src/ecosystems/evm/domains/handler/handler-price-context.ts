import type { QuoteResult } from '../quotes/quote-source';
import type { RouteFiOnchainRawQuote } from '../routefi/onchain/types';
import {
  BASE_HANDLER_CHAIN_ID,
  BASE_HANDLER_SCHEMA_VERSION,
  BSC_HANDLER_CHAIN_ID,
  BSC_HANDLER_SCHEMA_VERSION,
} from './handler-schema';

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
  if (chainId === BSC_HANDLER_CHAIN_ID) return BSC_HANDLER_SCHEMA_VERSION;
  if (chainId !== BASE_HANDLER_CHAIN_ID) return 'handler-unconfigured';
  const routeHash = getRouteFiRawQuote(quoteResult)?.quote.route.routeHash;
  return `${BASE_HANDLER_SCHEMA_VERSION}:${routeHash && !/^0x0{64}$/i.test(routeHash) ? routeHash.toLowerCase() : 'no-route'}`;
}
