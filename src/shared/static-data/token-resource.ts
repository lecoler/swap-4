import { decodeUtf8, sha256Hex } from './digest';
import { parseTokenListPayload, parseTokenRankingPayload } from './token-schema';
import type {
  StaticDataManifest,
  StaticDataResult,
  StaticResourceEntry,
  TokenListPayload,
  TokenRankingPayload,
} from './types';
import { resolveStaticDataUrl } from './url';

const TOKEN_LIST_MAX_BYTES = 2 * 1024 * 1024;
const TOKEN_RANKING_MAX_BYTES = 4 * 1024 * 1024;
const EMPTY_UPDATED_AT = '1970-01-01T00:00:00Z';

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

function tokenListCacheKey(chainId: number): string {
  return `w.staticData.tokenList.v2:${chainId}`;
}

function tokenRankingCacheKey(chainId: number): string {
  return `w.staticData.tokenRanking.v2:${chainId}`;
}

function readTokenListCache(
  storage: TokenResourceStorage | undefined,
  chainId: number,
): CachedTokenList | undefined {
  if (!storage) return undefined;
  const key = tokenListCacheKey(chainId);
  try {
    const raw = storage.getItem(key);
    if (!raw) return undefined;
    const cached = JSON.parse(raw) as CachedTokenList;
    if (cached.schemaVersion !== 2) throw new Error('Invalid token list cache');
    cached.payload = parseTokenListPayload(cached.payload, { chainId, entry: cached.entry });
    return cached;
  } catch {
    storage.removeItem(key);
    return undefined;
  }
}

function writeTokenListCache(
  storage: TokenResourceStorage | undefined,
  chainId: number,
  value: CachedTokenList,
): void {
  if (!storage) return;
  try {
    storage.setItem(tokenListCacheKey(chainId), JSON.stringify(value));
  } catch {
    // A valid network result remains usable when persistence is unavailable.
  }
}

function readTokenRankingCache(
  storage: TokenResourceStorage | undefined,
  chainId: number,
): CachedTokenRanking | undefined {
  if (!storage) return undefined;
  const key = tokenRankingCacheKey(chainId);
  try {
    const raw = storage.getItem(key);
    if (!raw) return undefined;
    const cached = JSON.parse(raw) as CachedTokenRanking;
    if (cached.schemaVersion !== 2) throw new Error('Invalid token ranking cache');
    cached.payload = parseTokenRankingPayload(cached.payload, { chainId, entry: cached.entry });
    return cached;
  } catch {
    storage.removeItem(key);
    return undefined;
  }
}

function writeTokenRankingCache(
  storage: TokenResourceStorage | undefined,
  chainId: number,
  value: CachedTokenRanking,
): void {
  if (!storage) return;
  try {
    storage.setItem(tokenRankingCacheKey(chainId), JSON.stringify(value));
  } catch {
    // A valid network result remains usable when persistence is unavailable.
  }
}

export async function getTokenList(
  context: TokenResourceContext,
  chainId: number,
  options: TokenResourceRequestOptions = {},
): Promise<StaticDataResult<TokenListPayload>> {
  const empty: TokenListPayload = {
    schemaVersion: 1,
    chainId,
    version: '',
    updatedAt: EMPTY_UPDATED_AT,
    tokens: [],
  };
  const cached = readTokenListCache(context.storage, chainId);
  if (options.revalidate === false) {
    return cached
      ? { data: cached.payload, source: 'cached', version: cached.entry.version, hash: cached.entry.hash }
      : { data: empty, source: 'cached' };
  }
  return context.requestWithRetry(async () => {
    try {
      const manifest = await context.loadManifest(options.signal);
      const entry = manifest.resources.tokenLists[String(chainId)];
      if (!entry) throw new Error(`Token list is unavailable for chain ${chainId}`);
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
        const payloadBytes = await context.readBytes(payloadResponse, TOKEN_LIST_MAX_BYTES);
        if (await sha256Hex(payloadBytes) !== entry.hash) throw new Error('Token list payload hash mismatch');
        const payload = parseTokenListPayload(JSON.parse(decodeUtf8(payloadBytes)) as unknown, { chainId, entry });
        writeTokenListCache(context.storage, chainId, { schemaVersion: 2, entry, payload });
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
  const cached = readTokenRankingCache(context.storage, chainId);
  if (options.revalidate === false) {
    return cached
      ? { data: cached.payload, source: 'cached', version: cached.entry.version, hash: cached.entry.hash }
      : { data: empty, source: 'cached' };
  }
  return context.requestWithRetry(async () => {
    try {
      const manifest = await context.loadManifest(options.signal);
      const entry = manifest.resources.tokenRankings[String(chainId)];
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
        writeTokenRankingCache(context.storage, chainId, { schemaVersion: 2, entry, payload });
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
      return cached
        ? { data: cached.payload, source: 'stale', version: cached.entry.version, hash: cached.entry.hash }
        : { data: empty, source: 'unavailable' };
    }
  }, options.signal);
}
