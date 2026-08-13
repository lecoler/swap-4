import { decodeUtf8, sha256Hex } from './digest';
import {
  getDefaultStaticDataPersistentCache,
  persistStaticDataCache,
  readStaticDataCacheWithLegacy,
  staticDataCacheActiveKeys,
  staticDataCacheProtectedChainKeys,
  type StaticDataPersistentCache,
} from './persistent-cache';
import { parseTokenListPayload, parseTokenRankingPayload } from './token-schema';
import type {
  StaticDataManifest,
  StaticDataResult,
  StaticResourceEntry,
  TokenListPayload,
  TokenRankingPayload,
} from './types';
import { resolveStaticDataUrl } from './url';
import { legacyStaticTokenListKey, legacyStaticTokenRankingKey } from '../storage/local-storage-evm-keys';

const TOKEN_LIST_MAX_BYTES = 2 * 1024 * 1024;
const TOKEN_RANKING_MAX_BYTES = 4 * 1024 * 1024;
const EMPTY_UPDATED_AT = '1970-01-01T00:00:00Z';
const MEMORY_CACHES = new WeakMap<object, Map<string, unknown>>();

interface CachedTokenList {
  schemaVersion: 2;
  entry: StaticResourceEntry;
  payload: TokenListPayload;
}

interface CachedTokenRanking {
  schemaVersion: 2;
  entry: StaticResourceEntry;
  payload: TokenRankingPayload;
}

type TokenResourceStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export interface TokenResourceRequestOptions {
  signal?: AbortSignal;
  revalidate?: boolean;
  refreshPayload?: boolean;
}

export interface TokenResourceContext {
  baseUrl: string;
  fetcher: typeof fetch;
  storage?: TokenResourceStorage;
  persistentCache?: StaticDataPersistentCache;
  origin?: string;
  requestTimeoutMs: number;
  loadManifest: (signal?: AbortSignal) => Promise<StaticDataManifest>;
  readBytes: (response: Response, maxBytes: number) => Promise<Uint8Array>;
  combineSignal: (
    signal: AbortSignal | undefined,
    timeoutMs: number,
  ) => { signal: AbortSignal; cleanup: () => void };
  requestWithRetry: <T>(
    request: () => Promise<StaticDataResult<T>>,
    signal?: AbortSignal,
  ) => Promise<StaticDataResult<T>>;
}

function tokenListLegacyCacheKey(chainId: number): string {
  return legacyStaticTokenListKey(chainId);
}

function tokenRankingLegacyCacheKey(chainId: number): string {
  return legacyStaticTokenRankingKey(chainId);
}

function tokenListCacheKey(chainId: number): string {
  return `token-list:${chainId}`;
}

function tokenRankingCacheKey(chainId: number): string {
  return `token-ranking:${chainId}`;
}

function persistentCache(context: TokenResourceContext): StaticDataPersistentCache {
  return context.persistentCache ?? getDefaultStaticDataPersistentCache();
}

function readMemoryCache(context: TokenResourceContext, key: string): unknown {
  return MEMORY_CACHES.get(context.loadManifest)?.get(key);
}

function writeMemoryCache(context: TokenResourceContext, key: string, value: unknown | undefined): void {
  if (value === undefined) {
    MEMORY_CACHES.get(context.loadManifest)?.delete(key);
    return;
  }
  let cache = MEMORY_CACHES.get(context.loadManifest);
  if (!cache) {
    cache = new Map();
    MEMORY_CACHES.set(context.loadManifest, cache);
  }
  cache.set(key, value);
}

async function readTokenListCache(
  context: TokenResourceContext,
  chainId: number,
): Promise<CachedTokenList | undefined> {
  const key = tokenListCacheKey(chainId);
  try {
    const memory = readMemoryCache(context, key);
    const cached = memory
      ? parseCachedTokenList(memory, chainId)
      : await readStaticDataCacheWithLegacy({
        cache: persistentCache(context),
        key,
        legacyKey: tokenListLegacyCacheKey(chainId),
        legacyStorage: context.storage,
        parse: (value) => parseCachedTokenList(value, chainId),
      });
    if (cached) writeMemoryCache(context, key, cached);
    return cached;
  } catch {
    writeMemoryCache(context, key, undefined);
    return undefined;
  }
}

function parseCachedTokenList(value: unknown, chainId: number): CachedTokenList {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid token list cache');
  const cached = value as CachedTokenList;
  if (cached.schemaVersion !== 2 || !cached.entry) throw new Error('Invalid token list cache');
  return {
    schemaVersion: 2,
    entry: cached.entry,
    payload: parseTokenListPayload(cached.payload, { chainId, entry: cached.entry }),
  };
}

function writeTokenListCache(
  context: TokenResourceContext,
  chainId: number,
  value: CachedTokenList,
  manifest: StaticDataManifest,
  valueByteLength: number,
): void {
  const key = tokenListCacheKey(chainId);
  writeMemoryCache(context, key, value);
  void persistStaticDataCache({
    cache: persistentCache(context),
    key,
    legacyKey: tokenListLegacyCacheKey(chainId),
    legacyStorage: context.storage,
    value,
    writeOptions: {
      valueByteLength,
      activeKeys: staticDataCacheActiveKeys(manifest),
      protectedKeys: staticDataCacheProtectedChainKeys(chainId),
    },
  });
}

async function readTokenRankingCache(
  context: TokenResourceContext,
  chainId: number,
): Promise<CachedTokenRanking | undefined> {
  const key = tokenRankingCacheKey(chainId);
  try {
    const memory = readMemoryCache(context, key);
    const cached = memory
      ? parseCachedTokenRanking(memory, chainId)
      : await readStaticDataCacheWithLegacy({
        cache: persistentCache(context),
        key,
        legacyKey: tokenRankingLegacyCacheKey(chainId),
        legacyStorage: context.storage,
        parse: (value) => parseCachedTokenRanking(value, chainId),
      });
    if (cached) writeMemoryCache(context, key, cached);
    return cached;
  } catch {
    writeMemoryCache(context, key, undefined);
    return undefined;
  }
}

function parseCachedTokenRanking(value: unknown, chainId: number): CachedTokenRanking {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid token ranking cache');
  const cached = value as CachedTokenRanking;
  if (cached.schemaVersion !== 2 || !cached.entry) throw new Error('Invalid token ranking cache');
  return {
    schemaVersion: 2,
    entry: cached.entry,
    payload: parseTokenRankingPayload(cached.payload, { chainId, entry: cached.entry }),
  };
}

function writeTokenRankingCache(
  context: TokenResourceContext,
  chainId: number,
  value: CachedTokenRanking,
  manifest: StaticDataManifest,
  valueByteLength: number,
): void {
  const key = tokenRankingCacheKey(chainId);
  writeMemoryCache(context, key, value);
  void persistStaticDataCache({
    cache: persistentCache(context),
    key,
    legacyKey: tokenRankingLegacyCacheKey(chainId),
    legacyStorage: context.storage,
    value,
    writeOptions: {
      valueByteLength,
      activeKeys: staticDataCacheActiveKeys(manifest),
      protectedKeys: staticDataCacheProtectedChainKeys(chainId),
    },
  });
}

export async function getTokenList(
  context: TokenResourceContext,
  chainId: number,
  options: TokenResourceRequestOptions = {},
): Promise<StaticDataResult<TokenListPayload>> {
  const empty: TokenListPayload = {
    schemaVersion: 2,
    chainId,
    version: '',
    updatedAt: EMPTY_UPDATED_AT,
    tokens: [],
  };
  const cachedPromise = readTokenListCache(context, chainId);
  if (options.revalidate === false) {
    const cached = await cachedPromise;
    return cached
      ? { data: cached.payload, source: 'cached', version: cached.entry.version, hash: cached.entry.hash }
      : { data: empty, source: 'cached' };
  }
  return context.requestWithRetry(async () => {
    let cached: CachedTokenList | undefined;
    try {
      let manifest: StaticDataManifest;
      [cached, manifest] = await Promise.all([
        cachedPromise,
        context.loadManifest(options.signal),
      ]);
      const entry = manifest.resources.tokenLists?.[String(chainId)];
      if (!entry) throw new Error(`Token list is unavailable for chain ${chainId}`);
      if (cached?.entry.hash === entry.hash) {
        return {
          data: cached.payload,
          source: 'cached',
          revision: manifest.revision,
          version: entry.version,
          hash: entry.hash,
        };
      }
      const payloadRequest = context.combineSignal(options.signal, context.requestTimeoutMs);
      try {
        const { fetcher } = context;
        const payloadResponse = await fetcher(
          resolveStaticDataUrl(context.baseUrl, entry.url, context.origin),
          { cache: 'force-cache', signal: payloadRequest.signal },
        );
        const payloadBytes = await context.readBytes(payloadResponse, TOKEN_LIST_MAX_BYTES);
        if (await sha256Hex(payloadBytes) !== entry.hash) throw new Error('Token list payload hash mismatch');
        const payload = parseTokenListPayload(JSON.parse(decodeUtf8(payloadBytes)) as unknown, { chainId, entry });
        writeTokenListCache(
          context,
          chainId,
          { schemaVersion: 2, entry, payload },
          manifest,
          payloadBytes.byteLength,
        );
        return {
          data: payload,
          source: 'fresh',
          revision: manifest.revision,
          version: entry.version,
          hash: entry.hash,
        };
      } finally {
        payloadRequest.cleanup();
      }
    } catch (error) {
      if (options.signal?.aborted) throw error;
      cached ??= await cachedPromise;
      return cached
        ? { data: cached.payload, source: 'stale', version: cached.entry.version, hash: cached.entry.hash }
        : { data: empty, source: 'unavailable' };
    }
  }, options.signal);
}

export async function getTokenRanking(
  context: TokenResourceContext,
  chainId: number,
  options: TokenResourceRequestOptions = {},
): Promise<StaticDataResult<TokenRankingPayload>> {
  const empty: TokenRankingPayload = {
    schemaVersion: 1,
    chainId,
    version: '',
    updatedAt: EMPTY_UPDATED_AT,
    items: [],
  };
  const cachedPromise = readTokenRankingCache(context, chainId);
  if (options.revalidate === false) {
    const cached = await cachedPromise;
    return cached
      ? { data: cached.payload, source: 'cached', version: cached.entry.version, hash: cached.entry.hash }
      : { data: empty, source: 'cached' };
  }
  return context.requestWithRetry(async () => {
    let cached: CachedTokenRanking | undefined;
    try {
      let manifest: StaticDataManifest;
      [cached, manifest] = await Promise.all([
        cachedPromise,
        context.loadManifest(options.signal),
      ]);
      const entry = manifest.resources.tokenRankings?.[String(chainId)];
      if (!entry) throw new Error(`Token ranking is unavailable for chain ${chainId}`);
      if (!options.refreshPayload && cached?.entry.hash === entry.hash) {
        return {
          data: cached.payload,
          source: 'cached',
          revision: manifest.revision,
          version: entry.version,
          hash: entry.hash,
        };
      }
      const payloadRequest = context.combineSignal(options.signal, context.requestTimeoutMs);
      try {
        const { fetcher } = context;
        const payloadResponse = await fetcher(
          resolveStaticDataUrl(context.baseUrl, entry.url, context.origin),
          { cache: 'force-cache', signal: payloadRequest.signal },
        );
        const payloadBytes = await context.readBytes(payloadResponse, TOKEN_RANKING_MAX_BYTES);
        if (await sha256Hex(payloadBytes) !== entry.hash) throw new Error('Token ranking payload hash mismatch');
        const payload = parseTokenRankingPayload(JSON.parse(decodeUtf8(payloadBytes)) as unknown, { chainId, entry });
        writeTokenRankingCache(
          context,
          chainId,
          { schemaVersion: 2, entry, payload },
          manifest,
          payloadBytes.byteLength,
        );
        return {
          data: payload,
          source: 'fresh',
          revision: manifest.revision,
          version: entry.version,
          hash: entry.hash,
        };
      } finally {
        payloadRequest.cleanup();
      }
    } catch (error) {
      if (options.signal?.aborted) throw error;
      cached ??= await cachedPromise;
      return cached
        ? { data: cached.payload, source: 'stale', version: cached.entry.version, hash: cached.entry.hash }
        : { data: empty, source: 'unavailable' };
    }
  }, options.signal);
}
