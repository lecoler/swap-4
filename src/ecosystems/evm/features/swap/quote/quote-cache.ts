import type { PreviewQuote, PreviewRequest } from '../../../domains/routefi/types';
import { getChainRefreshIntervalMs } from '../../../config/chains';

export const QUOTE_CACHE_SOFT_REFRESH_MULTIPLIER = 2;
export const QUOTE_CACHE_HARD_EXPIRY_MULTIPLIER = 8;

export function getQuoteCacheSoftTtlMs(chainId: number): number {
  return getChainRefreshIntervalMs(chainId) * QUOTE_CACHE_SOFT_REFRESH_MULTIPLIER;
}

export function getQuoteCacheTtlMs(chainId: number): number {
  return getChainRefreshIntervalMs(chainId) * QUOTE_CACHE_HARD_EXPIRY_MULTIPLIER;
}

interface QuoteCacheEntry {
  preview: PreviewQuote;
  softExpiresAt: number;
  expiresAt: number;
}

const quoteCache = new Map<string, QuoteCacheEntry>();

export function buildQuoteCacheKey(request: PreviewRequest): string {
  const amount = request.quoteSide === 'EXACT_INPUT' ? request.amountIn : request.amountOut;
  const parts: Array<string | number> = [
    request.chainId,
    request.tokenIn.toLowerCase(),
    request.tokenOut.toLowerCase(),
    request.quoteSide,
    amount ?? '',
    request.slippageBps,
    request.feeMode,
    request.feeConfigVersion ?? '',
    request.internalIntentKey ?? '',
  ];
  parts.push(request.exactOutTaxBps ?? '');
  return parts.join('|');
}

export function getCachedPreview(key: string, now = Date.now()): PreviewQuote | undefined {
  const entry = quoteCache.get(key);
  if (!entry) return undefined;
  if (now >= entry.expiresAt) {
    quoteCache.delete(key);
    return undefined;
  }
  return entry.preview;
}

export function getCachedPreviewExpiresAt(key: string, now = Date.now()): number | undefined {
  const entry = quoteCache.get(key);
  if (!entry) return undefined;
  if (entry.expiresAt <= now) {
    quoteCache.delete(key);
    return undefined;
  }
  return entry.expiresAt;
}

export function getCachedPreviewSoftExpiresAt(key: string, now = Date.now()): number | undefined {
  const entry = quoteCache.get(key);
  if (!entry) return undefined;
  if (entry.expiresAt <= now) {
    quoteCache.delete(key);
    return undefined;
  }
  return entry.softExpiresAt;
}

export function setCachedPreview(
  chainId: number,
  key: string,
  preview: PreviewQuote,
  now = Date.now(),
): void {
  // 只缓存 preview 展示数据，不缓存 final quote、calldata 或任何可直接提交的钱包交易。
  quoteCache.set(key, {
    preview,
    softExpiresAt: now + getQuoteCacheSoftTtlMs(chainId),
    expiresAt: now + getQuoteCacheTtlMs(chainId),
  });
}

export function clearQuoteCache(): void {
  quoteCache.clear();
}
