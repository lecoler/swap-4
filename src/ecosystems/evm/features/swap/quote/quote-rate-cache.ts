import type { PreviewRequest } from '../../../domains/trading/types';
import type { QuoteRate } from '../../../domains/quotes/quote-estimate';

export const QUOTE_RATE_CACHE_MAX_ENTRIES = 64;

interface QuoteRateCacheEntry {
  rate: QuoteRate;
}

const quoteRateCache = new Map<string, QuoteRateCacheEntry>();

export function buildQuoteRateCacheKey(
  request: Pick<PreviewRequest, 'chainId' | 'tokenIn' | 'tokenOut' | 'quoteSide' | 'feeMode' | 'slippageBps' | 'feeConfigVersion' | 'recipient'>,
  sourceId: string,
): string {
  return [
    request.chainId,
    request.tokenIn.toLowerCase(),
    request.tokenOut.toLowerCase(),
    request.quoteSide,
    sourceId,
    request.feeMode,
    request.slippageBps,
    request.feeConfigVersion ?? '',
    ...(request.recipient ? [request.recipient.toLowerCase()] : []),
  ].join('|');
}

export function getCachedQuoteRate(key: string, _now = Date.now()): QuoteRate | undefined {
  const entry = quoteRateCache.get(key);
  if (!entry) return undefined;
  // Map 的插入顺序同时作为 LRU 顺序；读取命中后移动到末尾。
  quoteRateCache.delete(key);
  quoteRateCache.set(key, entry);
  return entry.rate;
}

export function setCachedQuoteRate(key: string, rate: QuoteRate): void {
  quoteRateCache.delete(key);
  quoteRateCache.set(key, { rate });
  while (quoteRateCache.size > QUOTE_RATE_CACHE_MAX_ENTRIES) {
    const oldestKey = quoteRateCache.keys().next().value as string | undefined;
    if (!oldestKey) break;
    quoteRateCache.delete(oldestKey);
  }
  if (rate.chainId === 56 && rate.quoteSource === 'unified-single-plan-v7') {
    void Promise.all([
      import('../../../domains/unified/core/rate-cache'),
      import('../../../domains/unified/chains/bsc/profile'),
    ]).then(([cache, profile]) => cache.setUnifiedRate({
      chainId: 56,
      protocolVersion: profile.BSC_UNIFIED_V7_PROFILE.protocolVersion,
      profileRevision: profile.BSC_UNIFIED_V7_PROFILE.profileRevision,
      tokenIn: rate.tokenIn,
      tokenOut: rate.tokenOut,
      quoteSide: rate.quoteSide,
    }, rate)).catch(() => undefined);
  }
}

export function clearQuoteRateCache(): void {
  quoteRateCache.clear();
}
