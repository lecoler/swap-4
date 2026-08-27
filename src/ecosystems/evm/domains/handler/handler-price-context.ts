import type { QuoteResult } from '../quotes/quote-source';
import { getHandlerCapabilities, getHandlerRouteFiContracts } from './handler-config';
import { isUnifiedV7RawQuote } from '../unified/core/types';

export function buildHandlerPriceContextKey(
  chainId: number,
  quoteResult?: QuoteResult,
): string {
  const profile = getHandlerCapabilities(chainId);
  if (!profile) return 'handler-unconfigured';
  const quoteEngine = getHandlerRouteFiContracts(chainId)?.quoteEngine;
  const base = quoteEngine
    ? `${profile.schemaVersion}:${quoteEngine.toLowerCase()}`
    : profile.schemaVersion;
  const raw = quoteResult?.raw;
  return isUnifiedV7RawQuote(raw)
    ? `${base}:pair-route:${raw.executionPlan.mainRoute.routeHash.toLowerCase()}`
    : base;
}
