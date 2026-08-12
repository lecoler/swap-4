export const STATIC_DATA_CACHE_DATABASE_NAME = 'w.staticDataCache.v1';

const DATABASE_VERSION = 1;
const RESOURCE_STORE = 'resources';
const OPEN_TIMEOUT_MS = 1_000;

interface PersistedStaticDataRecord {
  schemaVersion: 1;
  key: string;
  value: unknown;
}

export interface StaticDataPersistentCache {
  read(key: string): Promise<unknown | undefined>;
  write(key: string, value: unknown): Promise<boolean>;
  remove(key: string): Promise<void>;
}

export type LegacyStaticDataStorage = Pick<Storage, 'getItem' | 'removeItem'>;

function settleTransaction(
  transaction: IDBTransaction,
  resolve: (value: boolean) => void,
): void {
  let settled = false;
  const settle = (value: boolean) => {
    if (settled) return;
    settled = true;
    resolve(value);
  };
  transaction.oncomplete = () => settle(true);
  transaction.onerror = () => settle(false);
  transaction.onabort = () => settle(false);
}

export function createIndexedDbStaticDataCache(
  factory: IDBFactory | undefined = typeof indexedDB === 'undefined' ? undefined : indexedDB,
): StaticDataPersistentCache {
  let databasePromise: Promise<IDBDatabase | undefined> | undefined;

  const openDatabase = (): Promise<IDBDatabase | undefined> => {
    if (databasePromise) return databasePromise;
    databasePromise = new Promise((resolve) => {
      if (!factory) {
        resolve(undefined);
        return;
      }
      let settled = false;
      const settle = (database?: IDBDatabase) => {
        if (settled) {
          database?.close();
          return;
        }
        settled = true;
        globalThis.clearTimeout(timeout);
        resolve(database);
      };
      const timeout = globalThis.setTimeout(() => settle(undefined), OPEN_TIMEOUT_MS);
      try {
        const request = factory.open(STATIC_DATA_CACHE_DATABASE_NAME, DATABASE_VERSION);
        request.onupgradeneeded = () => {
          const database = request.result;
          if (!database.objectStoreNames.contains(RESOURCE_STORE)) {
            database.createObjectStore(RESOURCE_STORE, { keyPath: 'key' });
          }
        };
        request.onsuccess = () => {
          const database = request.result;
          database.onversionchange = () => database.close();
          settle(database);
        };
        request.onerror = () => settle(undefined);
        request.onblocked = () => settle(undefined);
      } catch {
        settle(undefined);
      }
    });
    return databasePromise;
  };

  return {
    async read(key) {
      const database = await openDatabase();
      if (!database) return undefined;
      return new Promise((resolve) => {
        let settled = false;
        const settle = (value?: unknown) => {
          if (settled) return;
          settled = true;
          resolve(value);
        };
        try {
          const transaction = database.transaction(RESOURCE_STORE, 'readonly');
          const request = transaction.objectStore(RESOURCE_STORE).get(key);
          request.onsuccess = () => {
            const record = request.result as PersistedStaticDataRecord | undefined;
            settle(record?.schemaVersion === 1 && record.key === key ? record.value : undefined);
          };
          request.onerror = () => settle(undefined);
          transaction.onabort = () => settle(undefined);
        } catch {
          settle(undefined);
        }
      });
    },

    async write(key, value) {
      const database = await openDatabase();
      if (!database) return false;
      return new Promise((resolve) => {
        try {
          const transaction = database.transaction(RESOURCE_STORE, 'readwrite');
          transaction.objectStore(RESOURCE_STORE).put({ schemaVersion: 1, key, value } satisfies PersistedStaticDataRecord);
          settleTransaction(transaction, resolve);
        } catch {
          resolve(false);
        }
      });
    },

    async remove(key) {
      const database = await openDatabase();
      if (!database) return;
      await new Promise<void>((resolve) => {
        try {
          const transaction = database.transaction(RESOURCE_STORE, 'readwrite');
          transaction.objectStore(RESOURCE_STORE).delete(key);
          transaction.oncomplete = () => resolve();
          transaction.onerror = () => resolve();
          transaction.onabort = () => resolve();
        } catch {
          resolve();
        }
      });
    },
  };
}

let defaultCache: StaticDataPersistentCache | undefined;

export function getDefaultStaticDataPersistentCache(): StaticDataPersistentCache {
  defaultCache ??= createIndexedDbStaticDataCache();
  return defaultCache;
}

function removeLegacyValue(storage: LegacyStaticDataStorage | undefined, key: string): void {
  try {
    storage?.removeItem(key);
  } catch {
    // Legacy cleanup must not affect a valid IndexedDB or network result.
  }
}

/**
 * TODO(STATIC-DATA-IDB-V1-LOCALSTORAGE-MIGRATION): remove the legacy read path
 * after the IndexedDB release has remained deployed for three stable frontend versions.
 */
export async function readStaticDataCacheWithLegacy<T>(options: {
  cache: StaticDataPersistentCache;
  key: string;
  legacyKey: string;
  legacyStorage?: LegacyStaticDataStorage;
  parse: (value: unknown) => T;
}): Promise<T | undefined> {
  try {
    const persisted = await options.cache.read(options.key);
    if (persisted !== undefined) {
      try {
        const parsed = options.parse(persisted);
        removeLegacyValue(options.legacyStorage, options.legacyKey);
        return parsed;
      } catch {
        await options.cache.remove(options.key);
      }
    }
  } catch {
    // IndexedDB failures fall through to the temporary legacy read path.
  }

  let raw: string | null;
  try {
    raw = options.legacyStorage?.getItem(options.legacyKey) ?? null;
  } catch {
    return undefined;
  }
  if (!raw) return undefined;

  try {
    const parsed = options.parse(JSON.parse(raw) as unknown);
    const migrated = await options.cache.write(options.key, parsed).catch(() => false);
    if (migrated) removeLegacyValue(options.legacyStorage, options.legacyKey);
    return parsed;
  } catch {
    removeLegacyValue(options.legacyStorage, options.legacyKey);
    return undefined;
  }
}

export async function persistStaticDataCache(options: {
  cache: StaticDataPersistentCache;
  key: string;
  legacyKey: string;
  legacyStorage?: LegacyStaticDataStorage;
  value: unknown;
}): Promise<void> {
  const persisted = await options.cache.write(options.key, options.value).catch(() => false);
  if (persisted) removeLegacyValue(options.legacyStorage, options.legacyKey);
}
