import type { Address } from '../routefi/types';

export interface CachedTokenMetadata {
  chainId: number;
  address: Address;
  symbol: string;
  name?: string;
  decimals?: number;
  logoUrl?: string;
  ownerAddress?: Address;
  updatedAt: number;
}

export const TOKEN_METADATA_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const STORAGE_PREFIX = 'momoswap.tokenMetadata.v1';
const memoryCache = new Map<string, CachedTokenMetadata>();

function defaultStorage(): Storage | undefined {
  return typeof localStorage === 'undefined' ? undefined : localStorage;
}

function cacheKey(chainId: number, address: string): string {
  return `${chainId}:${address.toLowerCase()}`;
}

function storageKey(chainId: number, address: string): string {
  return `${STORAGE_PREFIX}:${cacheKey(chainId, address)}`;
}

function isFresh(metadata: CachedTokenMetadata, now: number): boolean {
  return now - metadata.updatedAt <= TOKEN_METADATA_TTL_MS;
}

function parseCachedToken(raw: string | null): CachedTokenMetadata | undefined {
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw) as CachedTokenMetadata;
    if (!parsed.chainId || !parsed.address || !parsed.symbol || !parsed.updatedAt) return undefined;
    return parsed;
  } catch {
    return undefined;
  }
}

export function getCachedTokenMetadata(
  chainId: number,
  address: string,
  now = Date.now(),
  storage: Storage | undefined = defaultStorage(),
): CachedTokenMetadata | undefined {
  const key = cacheKey(chainId, address);
  const memory = memoryCache.get(key);
  if (memory && isFresh(memory, now)) return memory;
  if (memory) memoryCache.delete(key);

  const stored = parseCachedToken(storage?.getItem(storageKey(chainId, address)) ?? null);
  if (!stored || !isFresh(stored, now)) {
    storage?.removeItem(storageKey(chainId, address));
    return undefined;
  }

  memoryCache.set(key, stored);
  return stored;
}

export function setCachedTokenMetadata(
  metadata: CachedTokenMetadata,
  storage: Storage | undefined = defaultStorage(),
): void {
  const normalized = {
    ...metadata,
    address: metadata.address.toLowerCase() as Address,
    ownerAddress: metadata.ownerAddress?.toLowerCase() as Address | undefined,
  };
  memoryCache.set(cacheKey(normalized.chainId, normalized.address), normalized);
  storage?.setItem(storageKey(normalized.chainId, normalized.address), JSON.stringify(normalized));
}

export function clearTokenMetadataCache(storage: Storage | undefined = defaultStorage()): void {
  memoryCache.clear();
  if (!storage) return;
  for (let index = storage.length - 1; index >= 0; index -= 1) {
    const key = storage.key(index);
    if (key?.startsWith(STORAGE_PREFIX)) storage.removeItem(key);
  }
}
