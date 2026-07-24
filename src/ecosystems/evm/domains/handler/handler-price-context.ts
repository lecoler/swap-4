import type { QuoteResult } from '../quotes/quote-source';
import { getHandlerCapabilities } from './handler-config';

export function buildHandlerPriceContextKey(
  chainId: number,
  _quoteResult?: QuoteResult,
): string {
  const profile = getHandlerCapabilities(chainId);
  if (!profile) return 'handler-unconfigured';
  return profile.schemaVersion;
}
