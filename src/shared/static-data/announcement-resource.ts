import { parseAnnouncementsPayload } from './announcement-schema';
import { decodeUtf8, sha256Hex } from './digest';
import {
  getDefaultStaticDataPersistentCache,
  persistStaticDataCache,
  readStaticDataCacheWithLegacy,
  staticDataCacheActiveKeys,
  type StaticDataPersistentCache,
} from './persistent-cache';
import { combineSignal, waitForRetry } from './request-runtime';
import type {
  AnnouncementsPayload,
  StaticDataManifest,
  StaticDataResult,
  StaticResourceEntry,
} from './types';
import { resolveStaticDataUrl } from './url';
import { LOCAL_STORAGE_KEYS } from '../storage/local-storage-keys';

const ANNOUNCEMENTS_MAX_BYTES = 512 * 1024;
const ANNOUNCEMENT_CACHE_KEY = 'announcements';
const ANNOUNCEMENT_LEGACY_CACHE_KEY = LOCAL_STORAGE_KEYS.legacyStaticAnnouncements;
const EMPTY_ANNOUNCEMENTS: AnnouncementsPayload = {
  schemaVersion: 1,
  version: '',
  updatedAt: '1970-01-01T00:00:00Z',
  announcements: [],
};

interface CachedAnnouncements {
  schemaVersion: 1;
  entry: StaticResourceEntry;
  payload: AnnouncementsPayload;
}

const MEMORY_CACHE = new WeakMap<object, CachedAnnouncements>();

type AnnouncementStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
  & Partial<Pick<Storage, 'key' | 'length'>>;

export interface AnnouncementResourceContext {
  baseUrl?: string;
  fetcher: typeof fetch;
  storage?: AnnouncementStorage;
  persistentCache?: StaticDataPersistentCache;
  origin?: string;
  requestTimeoutMs: number;
  retryDelaysMs: readonly number[];
  loadManifest: (signal?: AbortSignal) => Promise<StaticDataManifest>;
}

export interface AnnouncementRequestOptions {
  signal?: AbortSignal;
  revalidate?: boolean;
}

async function readBytes(response: Response): Promise<Uint8Array> {
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength > ANNOUNCEMENTS_MAX_BYTES) throw new Error('Static data response is too large');
  return bytes;
}

function parseCached(value: unknown): CachedAnnouncements {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid announcement cache');
  const cached = value as CachedAnnouncements;
  if (cached.schemaVersion !== 1 || !cached.entry) throw new Error('Invalid announcement cache');
  return {
    schemaVersion: 1,
    entry: cached.entry,
    payload: parseAnnouncementsPayload(cached.payload, { entry: cached.entry }),
  };
}

function persistentCache(context: AnnouncementResourceContext): StaticDataPersistentCache {
  return context.persistentCache ?? getDefaultStaticDataPersistentCache();
}

async function readCache(context: AnnouncementResourceContext): Promise<CachedAnnouncements | undefined> {
  try {
    const memory = MEMORY_CACHE.get(context.loadManifest);
    if (memory) return parseCached(memory);
    const cached = await readStaticDataCacheWithLegacy({
      cache: persistentCache(context),
      key: ANNOUNCEMENT_CACHE_KEY,
      legacyKey: ANNOUNCEMENT_LEGACY_CACHE_KEY,
      legacyStorage: context.storage,
      parse: parseCached,
    });
    if (cached) MEMORY_CACHE.set(context.loadManifest, cached);
    return cached;
  } catch {
    MEMORY_CACHE.delete(context.loadManifest);
    return undefined;
  }
}

function persistCacheLater(
  context: AnnouncementResourceContext,
  value: CachedAnnouncements,
  manifest: StaticDataManifest,
  valueByteLength: number,
): void {
  MEMORY_CACHE.set(context.loadManifest, value);
  const persist = () => {
    void persistStaticDataCache({
      cache: persistentCache(context),
      key: ANNOUNCEMENT_CACHE_KEY,
      legacyKey: ANNOUNCEMENT_LEGACY_CACHE_KEY,
      legacyStorage: context.storage,
      value,
      writeOptions: {
        valueByteLength,
        activeKeys: staticDataCacheActiveKeys(manifest),
        protectedKeys: [ANNOUNCEMENT_CACHE_KEY],
      },
    });
  };
  if (typeof globalThis.requestIdleCallback === 'function') {
    globalThis.requestIdleCallback(persist, { timeout: 2_000 });
  } else {
    globalThis.setTimeout(persist, 0);
  }
}

async function requestAnnouncements(
  context: AnnouncementResourceContext,
  entry: StaticResourceEntry,
  signal?: AbortSignal,
): Promise<{ payload: AnnouncementsPayload; valueByteLength: number }> {
  if (!context.baseUrl) throw new Error('Static data is disabled');
  const request = combineSignal(signal, context.requestTimeoutMs);
  try {
    const { fetcher } = context;
    const response = await fetcher(resolveStaticDataUrl(context.baseUrl, entry.url, context.origin), {
      cache: 'force-cache',
      signal: request.signal,
    });
    const bytes = await readBytes(response);
    if (await sha256Hex(bytes) !== entry.hash) throw new Error('Announcement payload hash mismatch');
    return {
      payload: parseAnnouncementsPayload(JSON.parse(decodeUtf8(bytes)) as unknown, { entry }),
      valueByteLength: bytes.byteLength,
    };
  } finally {
    request.cleanup();
  }
}

export async function getAnnouncements(
  context: AnnouncementResourceContext,
  options: AnnouncementRequestOptions = {},
): Promise<StaticDataResult<AnnouncementsPayload>> {
  if (!context.baseUrl) return { data: EMPTY_ANNOUNCEMENTS, source: 'disabled' };
  const cachedPromise = readCache(context);

  let manifest: StaticDataManifest;
  try {
    manifest = await context.loadManifest(options.signal);
  } catch (error) {
    if (options.signal?.aborted) throw error;
    const cached = await cachedPromise;
    return cached
      ? { data: cached.payload, source: 'stale', version: cached.entry.version, hash: cached.entry.hash }
      : { data: EMPTY_ANNOUNCEMENTS, source: 'unavailable' };
  }

  const entry = manifest.resources.announcements;
  if (!entry) return { data: EMPTY_ANNOUNCEMENTS, source: 'disabled', revision: manifest.revision };
  const cached = await cachedPromise;
  if (cached?.entry.hash === entry.hash) {
    return { data: cached.payload, source: 'cached', revision: manifest.revision, version: entry.version, hash: entry.hash };
  }
  if (options.revalidate === false) {
    return cached
      ? { data: cached.payload, source: 'stale', revision: manifest.revision, version: cached.entry.version, hash: cached.entry.hash }
      : { data: EMPTY_ANNOUNCEMENTS, source: 'cached', revision: manifest.revision };
  }

  const attempt = async (): Promise<StaticDataResult<AnnouncementsPayload>> => {
    try {
      const { payload, valueByteLength } = await requestAnnouncements(context, entry, options.signal);
      persistCacheLater(context, { schemaVersion: 1, entry, payload }, manifest, valueByteLength);
      return { data: payload, source: 'fresh', revision: manifest.revision, version: entry.version, hash: entry.hash };
    } catch (error) {
      if (options.signal?.aborted) throw error;
      return cached
        ? { data: cached.payload, source: 'stale', revision: manifest.revision, version: cached.entry.version, hash: cached.entry.hash }
        : { data: EMPTY_ANNOUNCEMENTS, source: 'unavailable', revision: manifest.revision };
    }
  };

  let result = await attempt();
  for (const delayMs of context.retryDelaysMs) {
    if (result.source !== 'stale' && result.source !== 'unavailable') break;
    await waitForRetry(delayMs, options.signal);
    result = await attempt();
  }
  return result;
}
