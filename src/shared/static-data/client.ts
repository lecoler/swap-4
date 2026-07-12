import { normalizeStaticDataBaseUrl } from './config';
import { decodeUtf8, sha256Hex } from './digest';
import { parseBannersPayload, parseStaticDataManifest } from './schema';
import type { BannersPayload, StaticDataResult, StaticResourceEntry } from './types';
import { resolveStaticDataUrl } from './url';

const MANIFEST_MAX_BYTES = 128 * 1024;
const BANNERS_MAX_BYTES = 512 * 1024;
const REQUEST_TIMEOUT_MS = 8_000;
const EMPTY_BANNERS: BannersPayload = { schemaVersion: 1, version: '', updatedAt: '1970-01-01T00:00:00Z', banners: [] };

interface CachedBanners {
  schemaVersion: 1;
  entry: StaticResourceEntry;
  payload: BannersPayload;
}

export interface StaticBannerClient {
  getBanners(options?: { signal?: AbortSignal }): Promise<StaticDataResult<BannersPayload>>;
}

export interface StaticBannerClientOptions {
  baseUrl?: string;
  fetcher?: typeof fetch;
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  origin?: string;
}

function cacheKey(baseUrl: string): string {
  return `w.staticData.banners.v1:${encodeURIComponent(baseUrl)}`;
}

async function readBytes(response: Response, maxBytes: number): Promise<Uint8Array> {
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength > maxBytes) throw new Error('Static data response is too large');
  return bytes;
}

function combineSignal(signal?: AbortSignal): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  const timeout = globalThis.setTimeout(abort, REQUEST_TIMEOUT_MS);
  return {
    signal: controller.signal,
    cleanup: () => {
      globalThis.clearTimeout(timeout);
      signal?.removeEventListener('abort', abort);
    },
  };
}

export function createStaticBannerClient(options: StaticBannerClientOptions): StaticBannerClient {
  const baseUrl = normalizeStaticDataBaseUrl(options.baseUrl);
  const fetcher = options.fetcher ?? fetch;
  const storage = options.storage;
  const origin = options.origin ?? globalThis.location?.origin;

  const readCache = (): CachedBanners | undefined => {
    if (baseUrl === undefined || !storage) return undefined;
    try {
      const raw = storage.getItem(cacheKey(baseUrl));
      if (!raw) return undefined;
      const cached = JSON.parse(raw) as CachedBanners;
      if (cached.schemaVersion !== 1) throw new Error('Invalid banner cache');
      cached.payload = parseBannersPayload(cached.payload, { entry: cached.entry });
      return cached;
    } catch {
      storage.removeItem(cacheKey(baseUrl));
      return undefined;
    }
  };

  const writeCache = (value: CachedBanners): void => {
    if (baseUrl === undefined || !storage) return;
    try {
      storage.setItem(cacheKey(baseUrl), JSON.stringify(value));
    } catch {
      // A valid network result remains usable when persistence is unavailable.
    }
  };

  return {
    async getBanners(requestOptions = {}) {
      if (baseUrl === undefined) return { data: EMPTY_BANNERS, source: 'disabled' };
      const cached = readCache();
      const request = combineSignal(requestOptions.signal);
      try {
        const manifestResponse = await fetcher(resolveStaticDataUrl(baseUrl, '/manifest.json', origin), {
          cache: 'no-cache',
          signal: request.signal,
        });
        const manifestBytes = await readBytes(manifestResponse, MANIFEST_MAX_BYTES);
        const manifest = parseStaticDataManifest(JSON.parse(decodeUtf8(manifestBytes)) as unknown);
        const entry = manifest.resources.banners;
        if (cached?.entry.hash === entry.hash) {
          return { data: cached.payload, source: 'cached', revision: manifest.revision, version: entry.version, hash: entry.hash };
        }
        const payloadResponse = await fetcher(resolveStaticDataUrl(baseUrl, entry.url, origin), {
          cache: 'force-cache',
          signal: request.signal,
        });
        const payloadBytes = await readBytes(payloadResponse, BANNERS_MAX_BYTES);
        if (await sha256Hex(payloadBytes) !== entry.hash) throw new Error('Banner payload hash mismatch');
        const payload = parseBannersPayload(JSON.parse(decodeUtf8(payloadBytes)) as unknown, { entry });
        writeCache({ schemaVersion: 1, entry, payload });
        return { data: payload, source: 'fresh', revision: manifest.revision, version: entry.version, hash: entry.hash };
      } catch (error) {
        if (requestOptions.signal?.aborted) throw error;
        return cached
          ? { data: cached.payload, source: 'stale', version: cached.entry.version, hash: cached.entry.hash }
          : { data: EMPTY_BANNERS, source: 'stale' };
      } finally {
        request.cleanup();
      }
    },
  };
}

let defaultClient: StaticBannerClient | undefined;

export function getDefaultStaticBannerClient(): StaticBannerClient {
  defaultClient ??= createStaticBannerClient({
    baseUrl: import.meta.env.VITE_STATIC_DATA_BASE_URL,
    storage: typeof localStorage === 'undefined' ? undefined : localStorage,
  });
  return defaultClient;
}

export function clearDefaultStaticBannerClientForTests(): void {
  defaultClient = undefined;
}
