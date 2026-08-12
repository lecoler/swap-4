import { getStaticDataBaseUrl, normalizeStaticDataBaseUrl } from './config';
import { decodeUtf8, sha256Hex } from './digest';
import { parseBannersPayload, parseStaticDataManifest } from './schema';
import { combineSignal, waitForRetry } from './request-runtime';
import type { StaticDataPersistentCache } from './persistent-cache';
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
const REQUEST_TIMEOUT_MS = 8_000;
const MANIFEST_FRESH_MS = 60_000;
const EMPTY_BANNERS: BannersPayload = { schemaVersion: 1, version: '', updatedAt: '1970-01-01T00:00:00Z', banners: [] };

interface CachedBanners {
  schemaVersion: 2;
  entry: StaticResourceEntry;
  payload: BannersPayload;
}
interface StaticDataRequestOptions {
  signal?: AbortSignal;
  revalidate?: boolean;
  refreshPayload?: boolean;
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
  persistentCache?: StaticDataPersistentCache;
  origin?: string;
  requestTimeoutMs?: number;
  retryDelaysMs?: readonly number[];
}

function cacheKey(): string {
  return 'w.staticData.banners.v2';
}

async function readBytes(response: Response, maxBytes: number): Promise<Uint8Array> {
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength > maxBytes) throw new Error('Static data response is too large');
  return bytes;
}

export function createStaticDataClient(options: StaticBannerClientOptions): StaticDataClient {
  const baseUrl = normalizeStaticDataBaseUrl(options.baseUrl);
  const configuredFetcher = options.fetcher ?? fetch;
  const fetcher: typeof fetch = (input, init) => configuredFetcher(input, init);
  const storage = options.storage;
  const origin = options.origin ?? globalThis.location?.origin;
  const requestTimeoutMs = options.requestTimeoutMs ?? REQUEST_TIMEOUT_MS;
  const retryDelaysMs = options.retryDelaysMs ?? [1_000, 3_000, 10_000];
  if (storage) {
    void import('../storage/local-storage-cache-recovery')
      .then(({ removeObsoleteLocalStorageCaches }) => removeObsoleteLocalStorageCaches(storage))
      .catch(() => undefined);
  }
  let manifestSnapshot: { data: StaticDataManifest; expiresAt: number } | undefined;
  let manifestRequest: Promise<StaticDataManifest> | undefined;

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
        persistentCache: options.persistentCache,
        origin,
        requestTimeoutMs,
        retryDelaysMs,
        loadManifest,
      }, requestOptions);
    },
    async getTokenList(chainId, requestOptions = {}) {
      if (baseUrl === undefined) {
        return {
          data: {
            schemaVersion: 2,
            chainId,
            version: '',
            updatedAt: '1970-01-01T00:00:00Z',
            tokens: [],
          },
          source: 'disabled',
        };
      }
      const resource = await import('./token-resource');
      return resource.getTokenList({
        baseUrl,
        fetcher,
        storage,
        persistentCache: options.persistentCache,
        origin,
        requestTimeoutMs,
        loadManifest,
        readBytes,
        combineSignal,
        requestWithRetry,
      }, chainId, requestOptions);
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
      if (baseUrl === undefined) {
        return {
          data: {
            schemaVersion: 1,
            chainId,
            version: '',
            updatedAt: '1970-01-01T00:00:00Z',
            items: [],
          },
          source: 'disabled',
        };
      }
      const resource = await import('./token-resource');
      return resource.getTokenRanking({
        baseUrl,
        fetcher,
        storage,
        persistentCache: options.persistentCache,
        origin,
        requestTimeoutMs,
        loadManifest,
        readBytes,
        combineSignal,
        requestWithRetry,
      }, chainId, requestOptions);
    },
  };
}

export function createStaticBannerClient(options: StaticBannerClientOptions): StaticBannerClient {
  return createStaticDataClient(options);
}

let defaultClient: StaticDataClient | undefined;

export function getDefaultStaticDataClient(): StaticDataClient {
  defaultClient ??= createStaticDataClient({
    baseUrl: getStaticDataBaseUrl(),
    storage: typeof localStorage === 'undefined' ? undefined : localStorage,
  });
  return defaultClient;
}
