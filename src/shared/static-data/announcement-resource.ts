import { parseAnnouncementsPayload } from './announcement-schema';
import { decodeUtf8, sha256Hex } from './digest';
import type {
  AnnouncementsPayload,
  StaticDataManifest,
  StaticDataResult,
  StaticResourceEntry,
} from './types';
import { resolveStaticDataUrl } from './url';

const ANNOUNCEMENTS_MAX_BYTES = 512 * 1024;
const ANNOUNCEMENT_CACHE_KEY = 'w.staticData.announcements.v1';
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

type AnnouncementStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
  & Partial<Pick<Storage, 'key' | 'length'>>;

export interface AnnouncementResourceContext {
  baseUrl?: string;
  fetcher: typeof fetch;
  storage?: AnnouncementStorage;
  origin?: string;
  requestTimeoutMs: number;
  retryDelaysMs: readonly number[];
  loadManifest: (signal?: AbortSignal, force?: boolean) => Promise<StaticDataManifest>;
  readMemoryCache: () => unknown;
  writeMemoryCache: (value: unknown) => void;
}

export interface AnnouncementRequestOptions {
  signal?: AbortSignal;
  revalidate?: boolean;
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

function removeLegacyCaches(storage: AnnouncementStorage): void {
  try {
    if (typeof storage.key !== 'function' || typeof storage.length !== 'number') return;
    for (let index = storage.length - 1; index >= 0; index -= 1) {
      const key = storage.key(index);
      if (key?.startsWith('w.staticData.announcements.v1:')) storage.removeItem(key);
    }
  } catch {
    // Cleanup failure must not affect announcement loading.
  }
}

function readCache(context: AnnouncementResourceContext): CachedAnnouncements | undefined {
  try {
    const memory = context.readMemoryCache();
    if (memory) return parseCached(memory);
    const raw = context.storage?.getItem(ANNOUNCEMENT_CACHE_KEY);
    if (!raw) return undefined;
    const cached = parseCached(JSON.parse(raw) as unknown);
    context.writeMemoryCache(cached);
    return cached;
  } catch {
    try {
      context.storage?.removeItem(ANNOUNCEMENT_CACHE_KEY);
    } catch {
      // Invalid persistence is ignored when storage is unavailable.
    }
    return undefined;
  }
}

function persistCacheLater(context: AnnouncementResourceContext, value: CachedAnnouncements): void {
  context.writeMemoryCache(value);
  if (!context.storage) return;
  const persist = () => {
    try {
      context.storage?.setItem(ANNOUNCEMENT_CACHE_KEY, JSON.stringify(value));
    } catch {
      // The in-memory result remains usable when persistence is unavailable.
    }
  };
  if (typeof globalThis.requestIdleCallback === 'function') {
    globalThis.requestIdleCallback(persist, { timeout: 2_000 });
  } else {
    globalThis.setTimeout(persist, 0);
  }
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

async function requestAnnouncements(
  context: AnnouncementResourceContext,
  entry: StaticResourceEntry,
  signal?: AbortSignal,
): Promise<AnnouncementsPayload> {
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
    return parseAnnouncementsPayload(JSON.parse(decodeUtf8(bytes)) as unknown, { entry });
  } finally {
    request.cleanup();
  }
}

export async function getAnnouncements(
  context: AnnouncementResourceContext,
  options: AnnouncementRequestOptions = {},
): Promise<StaticDataResult<AnnouncementsPayload>> {
  if (!context.baseUrl) return { data: EMPTY_ANNOUNCEMENTS, source: 'disabled' };
  if (context.storage) removeLegacyCaches(context.storage);

  let manifest: StaticDataManifest;
  try {
    manifest = await context.loadManifest(options.signal);
  } catch (error) {
    if (options.signal?.aborted) throw error;
    const cached = readCache(context);
    return cached
      ? { data: cached.payload, source: 'stale', version: cached.entry.version, hash: cached.entry.hash }
      : { data: EMPTY_ANNOUNCEMENTS, source: 'unavailable' };
  }

  const entry = manifest.resources.announcements;
  if (!entry) return { data: EMPTY_ANNOUNCEMENTS, source: 'disabled', revision: manifest.revision };
  const cached = readCache(context);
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
      const payload = await requestAnnouncements(context, entry, options.signal);
      persistCacheLater(context, { schemaVersion: 1, entry, payload });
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
