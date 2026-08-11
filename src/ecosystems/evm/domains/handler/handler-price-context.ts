import type { QuoteResult } from '../quotes/quote-source';
import { getHandlerCapabilities, getHandlerRouteFiContracts } from './handler-config';

export function buildHandlerPriceContextKey(
  chainId: number,
  _quoteResult?: QuoteResult,
): string {
  const profile = getHandlerCapabilities(chainId);
  if (!profile) return 'handler-unconfigured';
  const quoteEngine = getHandlerRouteFiContracts(chainId)?.quoteEngine;
  return quoteEngine
    ? `${profile.schemaVersion}:${quoteEngine.toLowerCase()}`
    : profile.schemaVersion;
}
