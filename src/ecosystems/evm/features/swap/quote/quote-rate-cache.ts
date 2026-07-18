import type { FeeMode, PreviewRequest } from '../../../domains/routefi/types';
import { QUOTE_RATE_TTL_MS, type QuoteRate } from './quote-estimate';

export const QUOTE_RATE_CACHE_MAX_ENTRIES = 64;

export interface QuoteRateCacheContext {
  chainId: number;
  tokenIn: string;
  tokenOut: string;
  feeMode: FeeMode;
  slippageBps: number;
  feeConfigVersion?: string;
  sourceId: string;
}

interface QuoteRateCacheEntry {
  rate: QuoteRate;
}

const quoteRateCache = new Map<string, QuoteRateCacheEntry>();

export function buildQuoteRateCacheKey(
  request: Pick<PreviewRequest, 'chainId' | 'tokenIn' | 'tokenOut' | 'feeMode' | 'slippageBps' | 'feeConfigVersion'>,
  sourceId: string,
): string {
  return [
    request.chainId,
    request.tokenIn.toLowerCase(),
    request.tokenOut.toLowerCase(),
    sourceId,
    request.feeMode,
    request.slippageBps,
    request.feeConfigVersion ?? '',
  ].join('|');
}

export function getCachedQuoteRate(key: string, now = Date.now()): QuoteRate | undefined {
  const entry = quoteRateCache.get(key);
  if (!entry) return undefined;
  if (now - entry.rate.updatedAt > QUOTE_RATE_TTL_MS) {
    quoteRateCache.delete(key);
    return undefined;
  }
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
}

export function clearQuoteRateCache(): void {
  quoteRateCache.clear();
}
