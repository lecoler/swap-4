import { describe, expect, it } from 'vitest';
import {
  createIndexedDbStaticDataCache,
  persistStaticDataCache,
  planStaticDataCacheEvictions,
  readStaticDataCache,
  STATIC_DATA_CACHE_DATABASE_NAME,
  STATIC_DATA_CACHE_DATABASE_VERSION,
  STATIC_DATA_CACHE_MAX_ENTRIES_PER_RESOURCE,
  STATIC_DATA_CACHE_MAX_TOTAL_BYTES,
  staticDataCacheActiveKeys,
  staticDataCacheProtectedChainKeys,
  type StaticDataCacheRecordMetadata,
} from '../../src/shared/static-data/persistent-cache';
import { createMemoryStaticDataCache } from './static-data-cache-test-adapter';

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

  it('reads validated IndexedDB values and evicts malformed entries', async () => {
    const persistent = createMemoryStaticDataCache({ 'token-list:56': { value: 'cached' } });
    await expect(readStaticDataCache({ cache: persistent.cache, key: 'token-list:56', parse: (value) => value }))
      .resolves.toEqual({ value: 'cached' });
    await expect(readStaticDataCache({ cache: persistent.cache, key: 'token-list:56', parse: () => { throw new Error('invalid'); } }))
      .resolves.toBeUndefined();
    expect(persistent.values.has('token-list:56')).toBe(false);
  });

  it('ignores storage read, removal and write failures so callers can fetch fresh data', async () => {
    const cache = {
      read: async () => { throw new Error('unavailable'); },
      write: async () => { throw new Error('quota'); },
      remove: async () => { throw new Error('unavailable'); },
    };
    await expect(readStaticDataCache({ cache, key: 'announcements', parse: (value) => value })).resolves.toBeUndefined();
    await expect(readStaticDataCache({ cache: { ...cache, read: async () => 'invalid' }, key: 'announcements', parse: () => { throw new Error('invalid'); } })).resolves.toBeUndefined();
    await expect(persistStaticDataCache({ cache, key: 'announcements', value: {} })).resolves.toBeUndefined();
  });

  it('persists fresh data and its eviction policy to IndexedDB', async () => {
    const persistent = createMemoryStaticDataCache();
    const writeOptions = { valueByteLength: 32, protectedKeys: ['announcements'] };
    await persistStaticDataCache({ cache: persistent.cache, key: 'announcements', value: { fresh: true }, writeOptions });
    expect(persistent.writes).toEqual([{ key: 'announcements', value: { fresh: true }, options: writeOptions }]);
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
