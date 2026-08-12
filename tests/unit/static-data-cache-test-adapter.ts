import type {
  StaticDataCacheWriteOptions,
  StaticDataPersistentCache,
} from '../../src/shared/static-data/persistent-cache';

export function createMemoryStaticDataCache(initial: Record<string, unknown> = {}): {
  cache: StaticDataPersistentCache;
  values: Map<string, unknown>;
  writes: Array<{ key: string; value: unknown; options?: StaticDataCacheWriteOptions }>;
} {
  const values = new Map(Object.entries(initial));
  const writes: Array<{ key: string; value: unknown; options?: StaticDataCacheWriteOptions }> = [];
  return {
    values,
    writes,
    cache: {
      read: (key) => Promise.resolve(values.get(key)),
      write: (key, value, options) => {
        values.set(key, value);
        writes.push({ key, value, options });
        return Promise.resolve(true);
      },
      remove: (key) => {
        values.delete(key);
        return Promise.resolve();
      },
    },
  };
}
