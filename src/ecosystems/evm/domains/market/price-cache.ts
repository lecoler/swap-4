import { getQuoteCacheTtlMs } from '../../config/quote-lifetime';

interface PriceCacheEntry {
  prices: Record<string, number>;
  expiresAt: number;
}

const priceCache = new Map<string, PriceCacheEntry>();

export function buildPriceCacheKey(network: string, addresses: string[]): string {
  return `${network}|${addresses.map((address) => address.toLowerCase()).sort().join(',')}`;
}

export function getCachedPrices(key: string, now = Date.now()): Record<string, number> | undefined {
  const entry = priceCache.get(key);
  if (!entry) return undefined;
  if (now >= entry.expiresAt) {
    priceCache.delete(key);
    return undefined;
  }
  return entry.prices;
}

export function setCachedPrices(
  chainId: number,
  key: string,
  prices: Record<string, number>,
  now = Date.now(),
): void {
  // USD 价格只用于展示估值和影响预估，缓存不参与真实报价或交易提交。
  priceCache.set(key, {
    prices,
    expiresAt: now + getQuoteCacheTtlMs(chainId),
  });
}

export function clearPriceCache(): void {
  priceCache.clear();
}
