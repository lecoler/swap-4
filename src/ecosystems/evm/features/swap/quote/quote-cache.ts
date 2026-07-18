import type { PreviewQuote, PreviewRequest } from '../../../domains/routefi/types';

export const QUOTE_CACHE_TTL_MS = 3000;

interface QuoteCacheEntry {
  preview: PreviewQuote;
  createdAt: number;
}

const quoteCache = new Map<string, QuoteCacheEntry>();

export function buildQuoteCacheKey(request: PreviewRequest): string {
  const amount = request.quoteSide === 'EXACT_INPUT' ? request.amountIn : request.amountOut;
  return [
    request.chainId,
    request.tokenIn.toLowerCase(),
    request.tokenOut.toLowerCase(),
    request.quoteSide,
    amount ?? '',
    request.slippageBps,
    request.feeMode,
    request.feeConfigVersion ?? '',
  ].join('|');
}

export function getCachedPreview(key: string, now = Date.now()): PreviewQuote | undefined {
  const entry = quoteCache.get(key);
  if (!entry) return undefined;
  if (now - entry.createdAt >= QUOTE_CACHE_TTL_MS) {
    quoteCache.delete(key);
    return undefined;
  }
  return entry.preview;
}

export function getCachedPreviewExpiresAt(key: string, now = Date.now()): number | undefined {
  const entry = quoteCache.get(key);
  if (!entry) return undefined;
  const expiresAt = entry.createdAt + QUOTE_CACHE_TTL_MS;
  return expiresAt > now ? expiresAt : undefined;
}

export function setCachedPreview(key: string, preview: PreviewQuote, now = Date.now()): void {
  // 只缓存 preview 展示数据，不缓存 final quote、calldata 或任何可直接提交的钱包交易。
  quoteCache.set(key, { preview, createdAt: now });
}

export function clearQuoteCache(): void {
  quoteCache.clear();
}
