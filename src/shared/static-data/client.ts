import { normalizeStaticDataBaseUrl } from './config';
import { decodeUtf8, sha256Hex } from './digest';
import { parseBannersPayload, parseStaticDataManifest, parseTokenListPayload, parseTokenRankingPayload } from './schema';
import type {
  BannersPayload,
  AnnouncementsPayload,
  StaticDataManifest,
  StaticDataResult,
  StaticResourceEntry,
  TokenListPayload,
  TokenRankingPayload,
} from './types';
import { resolveStaticDataUrl } from './url';

const MANIFEST_MAX_BYTES = 128 * 1024;
const BANNERS_MAX_BYTES = 512 * 1024;
const TOKEN_LIST_MAX_BYTES = 2 * 1024 * 1024;
const TOKEN_RANKING_MAX_BYTES = 4 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 8_000;
const MANIFEST_FRESH_MS = 60_000;
const EMPTY_BANNERS: BannersPayload = { schemaVersion: 1, version: '', updatedAt: '1970-01-01T00:00:00Z', banners: [] };

interface CachedBanners {
  schemaVersion: 2;
  entry: StaticResourceEntry;
  payload: BannersPayload;
}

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

interface StaticDataRequestOptions {
  signal?: AbortSignal;
  revalidate?: boolean;
}

export interface StaticBannerClient {
  getBanners(options?: StaticDataRequestOptions): Promise<StaticDataResult<BannersPayload>>;
}

export interface StaticDataClient extends StaticBannerClient {
  getTokenList(chainId: number, options?: StaticDataRequestOptions): Promise<StaticDataResult<TokenListPayload>>;
  getTokenRanking(chainId: number, options?: StaticDataRequestOptions): Promise<StaticDataResult<TokenRankingPayload>>;
  getAnnouncements(options?: StaticDataRequestOptions): Promise<StaticDataResult<AnnouncementsPayload>>;
}

export interface StaticBannerClientOptions {
  baseUrl?: string;
  fetcher?: typeof fetch;
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> & Partial<Pick<Storage, 'key' | 'length'>>;
  origin?: string;
  requestTimeoutMs?: number;
  retryDelaysMs?: readonly number[];
}

function cacheKey(): string {
  return 'w.staticData.banners.v2';
}

function tokenListCacheKey(chainId: number): string {
  return `w.staticData.tokenList.v2:${chainId}`;
}

function tokenRankingCacheKey(chainId: number): string {
  return `w.staticData.tokenRanking.v2:${chainId}`;
}

function removeLegacyStaticDataCaches(
  storage: NonNullable<StaticBannerClientOptions['storage']>,
  baseUrl: string | undefined,
): void {
  if (baseUrl === undefined) return;
  try {
    storage.removeItem(`w.staticData.banners.v1:${encodeURIComponent(baseUrl)}`);
    if (typeof storage.key !== 'function' || typeof storage.length !== 'number') return;
    for (let index = storage.length - 1; index >= 0; index -= 1) {
      const key = storage.key(index);
      if (key?.startsWith('w.staticData.banners.v1:') || key?.startsWith('w.staticData.tokenList.v1:') || key?.startsWith('w.staticData.tokenRanking.v1:')) {
        storage.removeItem(key);
      }
    }
  } catch {
    // Legacy cache cleanup must not prevent fresh static-data requests.
  }
}

async function readBytes(response: Response, maxBytes: number): Promise<Uint8Array> {
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength > maxBytes) throw new Error('Static data response is too large');
  return bytes;
}

function combineSignal(signal: AbortSignal | undefined, timeoutMs: number): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  const timeout = globalThis.setTimeout(abort, timeoutMs);
  return {
    signal: controller.signal,
    cleanup: () => {
      globalThis.clearTimeout(timeout);
      signal?.removeEventListener('abort', abort);
    },
  };
}

function waitForRetry(delayMs: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(signal.reason ?? new Error('Static data request aborted'));
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      globalThis.clearTimeout(timeout);
      reject(signal?.reason ?? new Error('Static data request aborted'));
    };
    const timeout = globalThis.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, delayMs);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export function createStaticDataClient(options: StaticBannerClientOptions): StaticDataClient {
  const baseUrl = normalizeStaticDataBaseUrl(options.baseUrl);
  const fetcher = options.fetcher ?? fetch;
  const storage = options.storage;
  const origin = options.origin ?? globalThis.location?.origin;
  const requestTimeoutMs = options.requestTimeoutMs ?? REQUEST_TIMEOUT_MS;
  const retryDelaysMs = options.retryDelaysMs ?? [1_000, 3_000, 10_000];
  if (storage) removeLegacyStaticDataCaches(storage, baseUrl);
  let manifestSnapshot: { data: StaticDataManifest; expiresAt: number } | undefined;
  let manifestRequest: Promise<StaticDataManifest> | undefined;
  let announcementMemoryCache: unknown;

  const requestManifest = async (): Promise<StaticDataManifest> => {
    if (baseUrl === undefined) throw new Error('Static data is disabled');
    const request = combineSignal(undefined, requestTimeoutMs);
    try {
      const response = await fetcher(resolveStaticDataUrl(baseUrl, '/manifest.json', origin), {
        cache: 'no-cache',
        signal: request.signal,
      });
      const bytes = await readBytes(response, MANIFEST_MAX_BYTES);
      const manifest = parseStaticDataManifest(JSON.parse(decodeUtf8(bytes)) as unknown);
      manifestSnapshot = { data: manifest, expiresAt: Date.now() + MANIFEST_FRESH_MS };
      return manifest;
    } finally {
      request.cleanup();
    }
  };

  const loadManifest = async (signal?: AbortSignal): Promise<StaticDataManifest> => {
    if (signal?.aborted) throw signal.reason ?? new Error('Static data request aborted');
    if (manifestSnapshot && Date.now() < manifestSnapshot.expiresAt) return manifestSnapshot.data;
    if (!manifestRequest) {
      const pending = requestManifest();
      manifestRequest = pending;
      void pending.finally(() => {
        if (manifestRequest === pending) manifestRequest = undefined;
      }).catch(() => undefined);
    }
    const manifest = await manifestRequest;
    if (signal?.aborted) throw signal.reason ?? new Error('Static data request aborted');
    return manifest;
  };

  const readCache = (): CachedBanners | undefined => {
    if (baseUrl === undefined || !storage) return undefined;
    try {
      const raw = storage.getItem(cacheKey());
      if (!raw) return undefined;
      const cached = JSON.parse(raw) as CachedBanners;
      if (cached.schemaVersion !== 2) throw new Error('Invalid banner cache');
      cached.payload = parseBannersPayload(cached.payload, { entry: cached.entry });
      return cached;
    } catch {
      storage.removeItem(cacheKey());
      return undefined;
    }
  };

  const writeCache = (value: CachedBanners): void => {
    if (baseUrl === undefined || !storage) return;
    try {
      storage.setItem(cacheKey(), JSON.stringify(value));
    } catch {
      // A valid network result remains usable when persistence is unavailable.
    }
  };

  const readTokenListCache = (chainId: number): CachedTokenList | undefined => {
    if (baseUrl === undefined || !storage) return undefined;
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
  };

  const writeTokenListCache = (chainId: number, value: CachedTokenList): void => {
    if (baseUrl === undefined || !storage) return;
    try {
      storage.setItem(tokenListCacheKey(chainId), JSON.stringify(value));
    } catch {
      // A valid network result remains usable when persistence is unavailable.
    }
  };

  const readTokenRankingCache = (chainId: number): CachedTokenRanking | undefined => {
    if (baseUrl === undefined || !storage) return undefined;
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
  };

  const writeTokenRankingCache = (chainId: number, value: CachedTokenRanking): void => {
    if (baseUrl === undefined || !storage) return;
    try {
      storage.setItem(tokenRankingCacheKey(chainId), JSON.stringify(value));
    } catch {
      // A valid network result remains usable when persistence is unavailable.
    }
  };

  const requestWithRetry = async <T>(
    request: () => Promise<StaticDataResult<T>>,
    signal?: AbortSignal,
  ): Promise<StaticDataResult<T>> => {
    let result = await request();
    for (const delayMs of retryDelaysMs) {
      if (result.source !== 'stale' && result.source !== 'unavailable') return result;
      await waitForRetry(delayMs, signal);
      result = await request();
    }
    return result;
  };

  return {
    async getAnnouncements(requestOptions = {}) {
      const resource = await import('./announcement-resource');
      return resource.getAnnouncements({
        baseUrl,
        fetcher,
        storage,
        origin,
        requestTimeoutMs,
        retryDelaysMs,
        loadManifest,
        readMemoryCache: () => announcementMemoryCache,
        writeMemoryCache: (value) => {
          announcementMemoryCache = value;
        },
      }, requestOptions);
    },
    async getTokenList(chainId, requestOptions = {}) {
      const empty: TokenListPayload = {
        schemaVersion: 1,
        chainId,
        version: '',
        updatedAt: '1970-01-01T00:00:00Z',
        tokens: [],
      };
      if (baseUrl === undefined) return { data: empty, source: 'disabled' };
      const cached = readTokenListCache(chainId);
      if (requestOptions.revalidate === false) {
        return cached
          ? { data: cached.payload, source: 'cached', version: cached.entry.version, hash: cached.entry.hash }
          : { data: empty, source: 'cached' };
      }
      return requestWithRetry(async () => {
        try {
          const manifest = await loadManifest(requestOptions.signal);
          const entry = manifest.resources.tokenLists[String(chainId)];
          if (!entry) throw new Error(`Token list is unavailable for chain ${chainId}`);
          if (cached?.entry.hash === entry.hash) {
            return { data: cached.payload, source: 'cached', revision: manifest.revision, version: entry.version, hash: entry.hash };
          }
          const payloadRequest = combineSignal(requestOptions.signal, requestTimeoutMs);
          try {
            const payloadResponse = await fetcher(resolveStaticDataUrl(baseUrl, entry.url, origin), {
              cache: 'force-cache',
              signal: payloadRequest.signal,
            });
            const payloadBytes = await readBytes(payloadResponse, TOKEN_LIST_MAX_BYTES);
            if (await sha256Hex(payloadBytes) !== entry.hash) throw new Error('Token list payload hash mismatch');
            const payload = parseTokenListPayload(JSON.parse(decodeUtf8(payloadBytes)) as unknown, { chainId, entry });
            writeTokenListCache(chainId, { schemaVersion: 2, entry, payload });
            return { data: payload, source: 'fresh', revision: manifest.revision, version: entry.version, hash: entry.hash };
          } finally {
            payloadRequest.cleanup();
          }
        } catch (error) {
          if (requestOptions.signal?.aborted) throw error;
          return cached
            ? { data: cached.payload, source: 'stale', version: cached.entry.version, hash: cached.entry.hash }
            : { data: empty, source: 'unavailable' };
        }
      }, requestOptions.signal);
    },
    async getBanners(requestOptions = {}) {
      if (baseUrl === undefined) return { data: EMPTY_BANNERS, source: 'disabled' };
      const cached = readCache();
      if (requestOptions.revalidate === false) {
        return cached
          ? { data: cached.payload, source: 'cached', version: cached.entry.version, hash: cached.entry.hash }
          : { data: EMPTY_BANNERS, source: 'cached' };
      }
      return requestWithRetry(async () => {
        try {
          const manifest = await loadManifest(requestOptions.signal);
          const entry = manifest.resources.banners;
          if (cached?.entry.hash === entry.hash) {
            return { data: cached.payload, source: 'cached', revision: manifest.revision, version: entry.version, hash: entry.hash };
          }
          const payloadRequest = combineSignal(requestOptions.signal, requestTimeoutMs);
          try {
            const payloadResponse = await fetcher(resolveStaticDataUrl(baseUrl, entry.url, origin), {
              cache: 'force-cache',
              signal: payloadRequest.signal,
            });
            const payloadBytes = await readBytes(payloadResponse, BANNERS_MAX_BYTES);
            if (await sha256Hex(payloadBytes) !== entry.hash) throw new Error('Banner payload hash mismatch');
            const payload = parseBannersPayload(JSON.parse(decodeUtf8(payloadBytes)) as unknown, { entry });
            writeCache({ schemaVersion: 2, entry, payload });
            return { data: payload, source: 'fresh', revision: manifest.revision, version: entry.version, hash: entry.hash };
          } finally {
            payloadRequest.cleanup();
          }
        } catch (error) {
          if (requestOptions.signal?.aborted) throw error;
          return cached
            ? { data: cached.payload, source: 'stale', version: cached.entry.version, hash: cached.entry.hash }
            : { data: EMPTY_BANNERS, source: 'unavailable' };
        }
      }, requestOptions.signal);
    },
    async getTokenRanking(chainId, requestOptions = {}) {
      const empty: TokenRankingPayload = {
        schemaVersion: 1,
        chainId,
        version: '',
        updatedAt: '1970-01-01T00:00:00Z',
        items: [],
      };
      if (baseUrl === undefined) return { data: empty, source: 'disabled' };
      const cached = readTokenRankingCache(chainId);
      if (requestOptions.revalidate === false) {
        return cached
          ? { data: cached.payload, source: 'cached', version: cached.entry.version, hash: cached.entry.hash }
          : { data: empty, source: 'cached' };
      }
      return requestWithRetry(async () => {
        try {
          const manifest = await loadManifest(requestOptions.signal);
          const entry = manifest.resources.tokenRankings[String(chainId)];
          if (!entry) throw new Error(`Token ranking is unavailable for chain ${chainId}`);
          if (cached?.entry.hash === entry.hash) {
            return { data: cached.payload, source: 'cached', revision: manifest.revision, version: entry.version, hash: entry.hash };
          }
          const payloadRequest = combineSignal(requestOptions.signal, requestTimeoutMs);
          try {
            const payloadResponse = await fetcher(resolveStaticDataUrl(baseUrl, entry.url, origin), {
              cache: 'force-cache',
              signal: payloadRequest.signal,
            });
            const payloadBytes = await readBytes(payloadResponse, TOKEN_RANKING_MAX_BYTES);
            if (await sha256Hex(payloadBytes) !== entry.hash) throw new Error('Token ranking payload hash mismatch');
            const payload = parseTokenRankingPayload(JSON.parse(decodeUtf8(payloadBytes)) as unknown, { chainId, entry });
            writeTokenRankingCache(chainId, { schemaVersion: 2, entry, payload });
            return { data: payload, source: 'fresh', revision: manifest.revision, version: entry.version, hash: entry.hash };
          } finally {
            payloadRequest.cleanup();
          }
        } catch (error) {
          if (requestOptions.signal?.aborted) throw error;
          return cached
            ? { data: cached.payload, source: 'stale', version: cached.entry.version, hash: cached.entry.hash }
            : { data: empty, source: 'unavailable' };
        }
      }, requestOptions.signal);
    },
  };
}

export function createStaticBannerClient(options: StaticBannerClientOptions): StaticBannerClient {
  return createStaticDataClient(options);
}

let defaultClient: StaticDataClient | undefined;

export function getDefaultStaticDataClient(): StaticDataClient {
  defaultClient ??= createStaticDataClient({
    baseUrl: import.meta.env.VITE_STATIC_DATA_BASE_URL,
    storage: typeof localStorage === 'undefined' ? undefined : localStorage,
  });
  return defaultClient;
}

export function getDefaultStaticBannerClient(): StaticBannerClient {
  return getDefaultStaticDataClient();
}

export function clearDefaultStaticBannerClientForTests(): void {
  defaultClient = undefined;
}
