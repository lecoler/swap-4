import type { QuoteResult } from '../quotes/quote-source';
import { getHandlerCapabilities, getHandlerRouteFiContracts } from './handler-config';
import { isUnifiedSwapChain } from '../unified/core/chain-engine';
import { isAggregatorQuote } from '../swap-aggregator/types';

export function buildHandlerPriceContextKey(
  chainId: number,
  quoteResult?: QuoteResult,
): string {
  const raw = quoteResult?.raw;
  if (isAggregatorQuote(raw) && raw.deployment.chainId === chainId)
    return `aggregator-price:${raw.deployment.revision}:${raw.routeHash}`;
  if (isUnifiedSwapChain(chainId)) return 'unified-market-price';
  const profile = getHandlerCapabilities(chainId);
  if (!profile) return 'handler-unconfigured';
  const quoteEngine = getHandlerRouteFiContracts(chainId)?.quoteEngine;
  const base = quoteEngine
    ? `${profile.schemaVersion}:${quoteEngine.toLowerCase()}`
    : profile.schemaVersion;
  return base;
}
