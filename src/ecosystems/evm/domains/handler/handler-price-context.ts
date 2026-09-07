import type { QuoteResult } from '../quotes/quote-source';
import { getHandlerCapabilities, getHandlerRouteFiContracts } from './handler-config';
import { isUnifiedSwapChain } from '../unified/core/chain-engine';

export function buildHandlerPriceContextKey(
  chainId: number,
  _quoteResult?: QuoteResult,
): string {
  if (isUnifiedSwapChain(chainId)) return 'unified-market-price';
  const profile = getHandlerCapabilities(chainId);
  if (!profile) return 'handler-unconfigured';
  const quoteEngine = getHandlerRouteFiContracts(chainId)?.quoteEngine;
  const base = quoteEngine
    ? `${profile.schemaVersion}:${quoteEngine.toLowerCase()}`
    : profile.schemaVersion;
  return base;
}
