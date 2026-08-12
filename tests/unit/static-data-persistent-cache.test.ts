import { describe, expect, it, vi } from 'vitest';
import {
  createIndexedDbStaticDataCache,
  persistStaticDataCache,
  readStaticDataCacheWithLegacy,
  STATIC_DATA_CACHE_DATABASE_NAME,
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

describe('static data persistent cache', () => {
  it('uses the dedicated IndexedDB name and degrades when IndexedDB is unavailable', async () => {
    const cache = createIndexedDbStaticDataCache(undefined);

    expect(STATIC_DATA_CACHE_DATABASE_NAME).toBe('w.staticDataCache.v1');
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
});
