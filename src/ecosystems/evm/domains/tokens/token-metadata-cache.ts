import type { Address } from '../routefi/types';
import { tokenMetadataKey } from '../../../../shared/storage/local-storage-evm-keys';
import { writeLocalStorageValue } from '../../../../shared/storage/local-storage-cache-recovery';

export interface CachedTokenMetadata {
  chainId: number;
  address: Address;
  symbol: string;
  name?: string;
  decimals?: number;
  logoUrl?: string;
  updatedAt: number;
}

type StoredTokenMetadata = Omit<CachedTokenMetadata, 'chainId' | 'address'>;

interface StoredChainTokenMetadata {
  schemaVersion: 2;
  chainId: number;
  items: Record<string, StoredTokenMetadata>;
}

export const TOKEN_METADATA_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const TOKEN_METADATA_MAX_ENTRIES_PER_CHAIN = 256;

const memoryCache = new Map<string, CachedTokenMetadata>();

function defaultStorage(): Storage | undefined {
  return typeof localStorage === 'undefined' ? undefined : localStorage;
}

function cacheKey(chainId: number, address: string): string {
  return `${chainId}:${address.toLowerCase()}`;
}

function storageKey(chainId: number): string {
  return tokenMetadataKey(chainId);
}

function isFresh(metadata: Pick<CachedTokenMetadata, 'updatedAt'>, now: number): boolean {
  return now - metadata.updatedAt <= TOKEN_METADATA_TTL_MS;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function isValidDecimals(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 255;
}

function parseStoredMetadata(value: unknown): StoredTokenMetadata | undefined {
  if (!isRecord(value) || typeof value.symbol !== 'string' || !value.symbol || typeof value.updatedAt !== 'number') return undefined;
  if (value.name !== undefined && typeof value.name !== 'string') return undefined;
  if (
    value.decimals !== undefined
    && !isValidDecimals(value.decimals)
  ) return undefined;
  if (value.logoUrl !== undefined && typeof value.logoUrl !== 'string') return undefined;
  return {
    symbol: value.symbol,
    name: value.name,
    decimals: value.decimals,
    logoUrl: value.logoUrl,
    updatedAt: value.updatedAt,
  } as StoredTokenMetadata;
}

function parseChainCache(raw: string | null, chainId: number): StoredChainTokenMetadata {
  const empty: StoredChainTokenMetadata = { schemaVersion: 2, chainId, items: {} };
  if (!raw) return empty;
  try {
    const value = JSON.parse(raw) as unknown;
    if (!isRecord(value) || value.schemaVersion !== 2 || value.chainId !== chainId || !isRecord(value.items)) return empty;
    const items: Record<string, StoredTokenMetadata> = {};
    for (const [address, metadata] of Object.entries(value.items)) {
      const parsed = parseStoredMetadata(metadata);
      if (parsed) items[address.toLowerCase()] = parsed;
    }
    return { schemaVersion: 2, chainId, items };
  } catch {
    return empty;
  }
}

function pruneItems(items: Record<string, StoredTokenMetadata>, now: number): Record<string, StoredTokenMetadata> {
  return Object.fromEntries(
    Object.entries(items)
      .filter(([, metadata]) => isFresh(metadata, now))
      .sort((left, right) => right[1].updatedAt - left[1].updatedAt)
      .slice(0, TOKEN_METADATA_MAX_ENTRIES_PER_CHAIN),
  );
}

function writeChainCache(storage: Storage, chainId: number, items: Record<string, StoredTokenMetadata>): void {
  writeLocalStorageValue(
    storage,
    storageKey(chainId),
    JSON.stringify({ schemaVersion: 2, chainId, items } satisfies StoredChainTokenMetadata),
  );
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
  if (!storage) return undefined;

  const chainCache = parseChainCache(storage.getItem(storageKey(chainId)), chainId);
  const normalizedAddress = address.toLowerCase() as Address;
  const stored = chainCache.items[normalizedAddress];
  if (!stored || !isFresh(stored, now)) {
    if (stored) {
      delete chainCache.items[normalizedAddress];
      writeChainCache(storage, chainId, chainCache.items);
    }
    return undefined;
  }

  const metadata: CachedTokenMetadata = { chainId, address: normalizedAddress, ...stored };
  memoryCache.set(key, metadata);
  return metadata;
}

export function setCachedTokenMetadataBatch(
  metadataItems: CachedTokenMetadata[],
  storage: Storage | undefined = defaultStorage(),
): void {
  const byChain = new Map<number, CachedTokenMetadata[]>();
  for (const metadata of metadataItems) {
    if (metadata.decimals !== undefined && !isValidDecimals(metadata.decimals)) continue;
    const normalized = { ...metadata, address: metadata.address.toLowerCase() as Address };
    memoryCache.set(cacheKey(normalized.chainId, normalized.address), normalized);
    const chainItems = byChain.get(normalized.chainId);
    if (chainItems) chainItems.push(normalized);
    else byChain.set(normalized.chainId, [normalized]);
  }
  if (!storage) return;

  for (const [chainId, chainItems] of byChain) {
    const chainCache = parseChainCache(storage.getItem(storageKey(chainId)), chainId);
    for (const { address, chainId: _chainId, ...metadata } of chainItems) {
      chainCache.items[address] = metadata;
    }
    const newestTimestamp = Math.max(...chainItems.map((metadata) => metadata.updatedAt));
    writeChainCache(storage, chainId, pruneItems(chainCache.items, newestTimestamp));
  }
}

export function setCachedTokenMetadata(
  metadata: CachedTokenMetadata,
  storage: Storage | undefined = defaultStorage(),
): void {
  setCachedTokenMetadataBatch([metadata], storage);
}

export function clearTokenMetadataCache(storage: Storage | undefined = defaultStorage()): void {
  memoryCache.clear();
  if (!storage) return;
  for (let index = storage.length - 1; index >= 0; index -= 1) {
    const key = storage.key(index);
    if (key && tokenMetadataKey(Number(key.slice(key.lastIndexOf(':') + 1))) === key) storage.removeItem(key);
  }
}
