export const PRICE_CACHE_TTL_MS = 60_000;

interface PriceCacheEntry {
  prices: Record<string, number>;
  createdAt: number;
}

const priceCache = new Map<string, PriceCacheEntry>();

export function buildPriceCacheKey(network: string, addresses: string[]): string {
  return `${network}|${addresses.map((address) => address.toLowerCase()).sort().join(',')}`;
}

export function getCachedPrices(key: string, now = Date.now()): Record<string, number> | undefined {
  const entry = priceCache.get(key);
  if (!entry) return undefined;
  if (now - entry.createdAt > PRICE_CACHE_TTL_MS) {
    priceCache.delete(key);
    return undefined;
  }
  return entry.prices;
}

export function setCachedPrices(key: string, prices: Record<string, number>, now = Date.now()): void {
  // USD 价格只用于展示估值和影响预估，缓存不参与真实报价或交易提交。
  priceCache.set(key, { prices, createdAt: now });
}

export function clearPriceCache(): void {
  priceCache.clear();
}
