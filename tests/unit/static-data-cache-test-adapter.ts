import type { StaticDataPersistentCache } from '../../src/shared/static-data/persistent-cache';

export function createMemoryStaticDataCache(initial: Record<string, unknown> = {}): {
  cache: StaticDataPersistentCache;
  values: Map<string, unknown>;
} {
  const values = new Map(Object.entries(initial));
  return {
    values,
    cache: {
      read: (key) => Promise.resolve(values.get(key)),
      write: (key, value) => {
        values.set(key, value);
        return Promise.resolve(true);
      },
      remove: (key) => {
        values.delete(key);
        return Promise.resolve();
      },
    },
  };
}
