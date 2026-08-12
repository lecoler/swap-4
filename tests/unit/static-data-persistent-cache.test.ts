import { describe, expect, it, vi } from 'vitest';
import {
  createIndexedDbStaticDataCache,
  persistStaticDataCache,
  planStaticDataCacheEvictions,
  readStaticDataCacheWithLegacy,
  staticDataCacheActiveKeys,
  staticDataCacheProtectedChainKeys,
  STATIC_DATA_CACHE_DATABASE_NAME,
  STATIC_DATA_CACHE_DATABASE_VERSION,
  STATIC_DATA_CACHE_MAX_ENTRIES_PER_RESOURCE,
  STATIC_DATA_CACHE_MAX_TOTAL_BYTES,
  type StaticDataCacheRecordMetadata,
  type StaticDataPersistentCache,
} from '../../src/shared/static-data/persistent-cache';
import { createMemoryStaticDataCache } from './static-data-cache-test-adapter';

function legacyStorage(initial: Record<string, string>): {
  storage: Pick<Storage, 'getItem' | 'removeItem' | 'setItem'>;
  values: Map<string, string>;
} {
  const values = new Map(Object.entries(initial));
  return {
    values,
    storage: {
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, value),
      removeItem: (key) => void values.delete(key),
    },
  };
}

function metadata(
  key: string,
  lastUsedAt: number,
  byteLength = 1_024,
): StaticDataCacheRecordMetadata {
  return { schemaVersion: 1, key, lastUsedAt, byteLength };
}

describe('static data persistent cache', () => {
  it('uses the dedicated IndexedDB name and degrades when IndexedDB is unavailable', async () => {
    const cache = createIndexedDbStaticDataCache(undefined);

    expect(STATIC_DATA_CACHE_DATABASE_NAME).toBe('w.staticDataCache.v1');
    expect(STATIC_DATA_CACHE_DATABASE_VERSION).toBe(2);
    await expect(cache.read('token-list:56')).resolves.toBeUndefined();
    await expect(cache.write('token-list:56', { value: true })).resolves.toBe(false);
    await expect(cache.remove('token-list:56')).resolves.toBeUndefined();
  });

  it('migrates a valid legacy localStorage value and removes it only after persistence succeeds', async () => {
    const legacy = legacyStorage({ legacy: JSON.stringify({ schemaVersion: 2, value: 'cached' }) });
    const persistent = createMemoryStaticDataCache();

    await expect(readStaticDataCacheWithLegacy({
      cache: persistent.cache,
      key: 'token-list:56',
      legacyKey: 'legacy',
      legacyStorage: legacy.storage,
      parse: (value) => value as { schemaVersion: number; value: string },
    })).resolves.toEqual({ schemaVersion: 2, value: 'cached' });

    expect(persistent.values.get('token-list:56')).toEqual({ schemaVersion: 2, value: 'cached' });
    expect(legacy.values.has('legacy')).toBe(false);
  });

  it('passes the legacy JSON byte size into the IndexedDB migration write', async () => {
    const legacy = legacyStorage({ legacy: JSON.stringify({ value: '代币' }) });
    const persistent = createMemoryStaticDataCache();

    await readStaticDataCacheWithLegacy({
      cache: persistent.cache,
      key: 'token-list:56',
      legacyKey: 'legacy',
      legacyStorage: legacy.storage,
      parse: (value) => value,
    });

    expect(persistent.writes[0]?.options?.valueByteLength).toBe(
      new TextEncoder().encode(JSON.stringify({ value: '代币' })).byteLength,
    );
  });

  it('keeps the legacy value when IndexedDB cannot persist it', async () => {
    const legacy = legacyStorage({ legacy: JSON.stringify({ value: 'cached' }) });
    const unavailable: StaticDataPersistentCache = {
      read: () => Promise.resolve(undefined),
      write: () => Promise.resolve(false),
      remove: () => Promise.resolve(),
    };

    await expect(readStaticDataCacheWithLegacy({
      cache: unavailable,
      key: 'announcements',
      legacyKey: 'legacy',
      legacyStorage: legacy.storage,
      parse: (value) => value as { value: string },
    })).resolves.toEqual({ value: 'cached' });
    expect(legacy.values.has('legacy')).toBe(true);
  });

  it('writes new data only to IndexedDB and removes a remaining legacy copy after success', async () => {
    const legacy = legacyStorage({ legacy: '{"old":true}' });
    const setItem = vi.spyOn(legacy.storage, 'setItem');
    const persistent = createMemoryStaticDataCache();

    await persistStaticDataCache({
      cache: persistent.cache,
      key: 'token-ranking:56',
      legacyKey: 'legacy',
      legacyStorage: legacy.storage,
      value: { fresh: true },
    });

    expect(persistent.values.get('token-ranking:56')).toEqual({ fresh: true });
    expect(setItem).not.toHaveBeenCalled();
    expect(legacy.values.has('legacy')).toBe(false);
  });

  it('evicts the least recently used token list after the per-resource limit', () => {
    const records = Array.from(
      { length: STATIC_DATA_CACHE_MAX_ENTRIES_PER_RESOURCE + 1 },
      (_, index) => metadata(`token-list:${index + 1}`, index + 1),
    );

    expect(planStaticDataCacheEvictions(records, {
      activeKeys: records.map((record) => record.key),
      protectedKeys: [`token-list:${records.length}`],
    })).toEqual(['token-list:1']);
  });

  it('evicts an entry removed from the manifest before an older active entry', () => {
    const active = Array.from(
      { length: STATIC_DATA_CACHE_MAX_ENTRIES_PER_RESOURCE },
      (_, index) => metadata(`token-ranking:${index + 1}`, index + 1),
    );
    const removedFromManifest = metadata('token-ranking:999', 10_000);

    expect(planStaticDataCacheEvictions([...active, removedFromManifest], {
      activeKeys: active.map((record) => record.key),
      protectedKeys: ['token-ranking:16'],
    })).toEqual(['token-ranking:999']);
  });

  it('uses the total soft byte limit across resource types and preserves protected keys', () => {
    const protectedRecord = metadata('token-list:56', 1, 12 * 1024 * 1024);
    const oldestEvictable = metadata('token-ranking:1', 2, 12 * 1024 * 1024);
    const newest = metadata('announcements', 3, 12 * 1024 * 1024);

    expect(STATIC_DATA_CACHE_MAX_TOTAL_BYTES).toBe(32 * 1024 * 1024);
    expect(planStaticDataCacheEvictions(
      [protectedRecord, oldestEvictable, newest],
      { protectedKeys: [protectedRecord.key] },
    )).toEqual([oldestEvictable.key]);
  });

  it('derives active Manifest keys and protects both records for the current chain', () => {
    expect(staticDataCacheActiveKeys({
      schemaVersion: 2,
      revision: 'revision',
      updatedAt: '2026-08-12T00:00:00Z',
      resources: {
        tokenLists: { '56': { version: 'v', hash: 'a'.repeat(64), url: '/list' } },
        tokenRankings: { '-1': { version: 'v', hash: 'b'.repeat(64), url: '/ranking' } },
        banners: { version: 'v', hash: 'c'.repeat(64), url: '/banners' },
        announcements: { version: 'v', hash: 'd'.repeat(64), url: '/announcements' },
      },
    })).toEqual(['token-list:56', 'token-ranking:-1', 'announcements']);
    expect(staticDataCacheProtectedChainKeys(56)).toEqual([
      'token-list:56',
      'token-ranking:56',
    ]);
  });
});
