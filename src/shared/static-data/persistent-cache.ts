import type { StaticDataManifest } from './types';

export const STATIC_DATA_CACHE_DATABASE_NAME = 'w.staticDataCache.v1';
export const STATIC_DATA_CACHE_DATABASE_VERSION = 2;
export const STATIC_DATA_CACHE_MAX_ENTRIES_PER_RESOURCE = 16;
export const STATIC_DATA_CACHE_MAX_TOTAL_BYTES = 32 * 1024 * 1024;

const RESOURCE_STORE = 'resources';
const METADATA_STORE = 'resourceMetadata';
const OPEN_TIMEOUT_MS = 1_000;
const RECORD_OVERHEAD_BYTES = 512;
const TOKEN_LIST_FALLBACK_BYTES = 2 * 1024 * 1024 + RECORD_OVERHEAD_BYTES;
const TOKEN_RANKING_FALLBACK_BYTES = 4 * 1024 * 1024 + RECORD_OVERHEAD_BYTES;
const ANNOUNCEMENT_FALLBACK_BYTES = 512 * 1024 + RECORD_OVERHEAD_BYTES;
const CHAIN_ID_PATTERN = /^(?:-1|[1-9]\d*)$/;

type StaticDataCacheResource = 'token-list' | 'token-ranking' | 'announcements';

interface PersistedStaticDataRecord {
  schemaVersion: 1;
  key: string;
  value: unknown;
}

export interface StaticDataCacheRecordMetadata {
  schemaVersion: 1;
  key: string;
  lastUsedAt: number;
  byteLength: number;
}

export interface StaticDataCacheWriteOptions {
  valueByteLength?: number;
  activeKeys?: readonly string[];
  protectedKeys?: readonly string[];
}

export interface StaticDataPersistentCache {
  read(key: string): Promise<unknown | undefined>;
  write(key: string, value: unknown, options?: StaticDataCacheWriteOptions): Promise<boolean>;
  remove(key: string): Promise<void>;
}

export type LegacyStaticDataStorage = Pick<Storage, 'getItem' | 'removeItem'>;

function cacheResource(key: string): StaticDataCacheResource | undefined {
  if (key === 'announcements') return 'announcements';
  const separator = key.indexOf(':');
  if (separator < 0 || !CHAIN_ID_PATTERN.test(key.slice(separator + 1))) return undefined;
  const prefix = key.slice(0, separator);
  if (prefix === 'token-list' || prefix === 'token-ranking') return prefix;
  return undefined;
}

function cacheChainId(key: string): string | undefined {
  const resource = cacheResource(key);
  if (resource !== 'token-list' && resource !== 'token-ranking') return undefined;
  return key.slice(key.indexOf(':') + 1);
}

function utf8ByteLength(value: string): number {
  let length = 0;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 0x80) {
      length += 1;
    } else if (code < 0x800) {
      length += 2;
    } else if (code >= 0xd800 && code <= 0xdbff && index + 1 < value.length) {
      const next = value.charCodeAt(index + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        length += 4;
        index += 1;
      } else {
        length += 3;
      }
    } else {
      length += 3;
    }
  }
  return length;
}

function fallbackByteLength(key: string): number {
  const resource = cacheResource(key);
  if (resource === 'token-list') return TOKEN_LIST_FALLBACK_BYTES;
  if (resource === 'token-ranking') return TOKEN_RANKING_FALLBACK_BYTES;
  if (resource === 'announcements') return ANNOUNCEMENT_FALLBACK_BYTES;
  return STATIC_DATA_CACHE_MAX_TOTAL_BYTES + 1;
}

function estimateRecordByteLength(key: string, value: unknown, valueByteLength?: number): number {
  let payloadBytes = valueByteLength;
  if (!Number.isSafeInteger(payloadBytes) || (payloadBytes ?? -1) < 0) {
    try {
      const serialized = JSON.stringify(value);
      payloadBytes = serialized === undefined
        ? fallbackByteLength(key)
        : utf8ByteLength(serialized);
    } catch {
      payloadBytes = fallbackByteLength(key);
    }
  }
  return Math.min(
    Number.MAX_SAFE_INTEGER,
    payloadBytes! + utf8ByteLength(key) + RECORD_OVERHEAD_BYTES,
  );
}

function isRecordMetadata(value: unknown, key?: string): value is StaticDataCacheRecordMetadata {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const metadata = value as Partial<StaticDataCacheRecordMetadata>;
  return metadata.schemaVersion === 1
    && typeof metadata.key === 'string'
    && (key === undefined || metadata.key === key)
    && cacheResource(metadata.key) !== undefined
    && typeof metadata.lastUsedAt === 'number'
    && Number.isFinite(metadata.lastUsedAt)
    && metadata.lastUsedAt >= 0
    && typeof metadata.byteLength === 'number'
    && Number.isSafeInteger(metadata.byteLength)
    && metadata.byteLength >= 0;
}

function metadataOrder(left: StaticDataCacheRecordMetadata, right: StaticDataCacheRecordMetadata): number {
  return left.lastUsedAt - right.lastUsedAt || left.key.localeCompare(right.key);
}

export function planStaticDataCacheEvictions(
  records: readonly StaticDataCacheRecordMetadata[],
  options: Pick<StaticDataCacheWriteOptions, 'activeKeys' | 'protectedKeys'> = {},
): string[] {
  const remaining = new Map(
    records
      .filter((record) => isRecordMetadata(record))
      .map((record) => [record.key, record]),
  );
  const activeKeys = options.activeKeys === undefined ? undefined : new Set(options.activeKeys);
  const protectedKeys = new Set(options.protectedKeys);
  const evicted: string[] = [];

  const recordsFor = (resource: StaticDataCacheResource): StaticDataCacheRecordMetadata[] => (
    [...remaining.values()].filter((record) => cacheResource(record.key) === resource)
  );
  const totalBytes = (): number => (
    [...remaining.values()].reduce((total, record) => total + record.byteLength, 0)
  );
  const countExceeded = (resource: StaticDataCacheResource): boolean => (
    recordsFor(resource).length > (resource === 'announcements' ? 1 : STATIC_DATA_CACHE_MAX_ENTRIES_PER_RESOURCE)
  );
  const totalExceeded = (): boolean => totalBytes() > STATIC_DATA_CACHE_MAX_TOTAL_BYTES;
  const overCapacity = (): boolean => (
    totalExceeded()
    || countExceeded('token-list')
    || countExceeded('token-ranking')
    || countExceeded('announcements')
  );
  const remove = (record: StaticDataCacheRecordMetadata): void => {
    remaining.delete(record.key);
    evicted.push(record.key);
  };
  const oldest = (
    predicate: (record: StaticDataCacheRecordMetadata) => boolean,
  ): StaticDataCacheRecordMetadata | undefined => (
    [...remaining.values()].filter(predicate).sort(metadataOrder)[0]
  );

  while (activeKeys && overCapacity()) {
    const isTotalExceeded = totalExceeded();
    const exceededResources = new Set<StaticDataCacheResource>(
      (['token-list', 'token-ranking', 'announcements'] as const).filter(countExceeded),
    );
    const candidate = oldest((record) => {
      const resource = cacheResource(record.key);
      return !protectedKeys.has(record.key)
        && !activeKeys.has(record.key)
        && resource !== undefined
        && (isTotalExceeded || exceededResources.has(resource));
    });
    if (!candidate) break;
    remove(candidate);
  }

  for (const resource of ['token-list', 'token-ranking', 'announcements'] as const) {
    const limit = resource === 'announcements' ? 1 : STATIC_DATA_CACHE_MAX_ENTRIES_PER_RESOURCE;
    while (recordsFor(resource).length > limit) {
      const candidate = oldest((record) => (
        cacheResource(record.key) === resource && !protectedKeys.has(record.key)
      ));
      if (!candidate) break;
      remove(candidate);
    }
  }

  while (totalExceeded()) {
    const candidate = oldest((record) => !protectedKeys.has(record.key));
    if (!candidate) break;
    remove(candidate);
  }

  return evicted;
}

export function staticDataCacheActiveKeys(manifest: StaticDataManifest): string[] {
  return [
    ...Object.keys(manifest.resources.tokenLists).map((chainId) => `token-list:${chainId}`),
    ...Object.keys(manifest.resources.tokenRankings).map((chainId) => `token-ranking:${chainId}`),
    ...(manifest.resources.announcements ? ['announcements'] : []),
  ];
}

export function staticDataCacheProtectedChainKeys(chainId: number): string[] {
  return [`token-list:${chainId}`, `token-ranking:${chainId}`];
}

function settleTransaction(
  transaction: IDBTransaction,
  resolve: (value: boolean) => void,
): void {
  let settled = false;
  const settle = (value: boolean): void => {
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
  let currentChainId: string | undefined;

  const rememberCurrentChain = (key: string): void => {
    currentChainId = cacheChainId(key) ?? currentChainId;
  };

  const openDatabase = (): Promise<IDBDatabase | undefined> => {
    if (databasePromise) return databasePromise;
    databasePromise = new Promise((resolve) => {
      if (!factory) {
        resolve(undefined);
        return;
      }
      let settled = false;
      const settle = (database?: IDBDatabase): void => {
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
        const request = factory.open(STATIC_DATA_CACHE_DATABASE_NAME, STATIC_DATA_CACHE_DATABASE_VERSION);
        request.onupgradeneeded = (event) => {
          const database = request.result;
          const transaction = request.transaction;
          const resourceStore = database.objectStoreNames.contains(RESOURCE_STORE)
            ? transaction?.objectStore(RESOURCE_STORE)
            : database.createObjectStore(RESOURCE_STORE, { keyPath: 'key' });
          const metadataStore = database.objectStoreNames.contains(METADATA_STORE)
            ? transaction?.objectStore(METADATA_STORE)
            : database.createObjectStore(METADATA_STORE, { keyPath: 'key' });
          if (!resourceStore || !metadataStore || event.oldVersion >= 2) return;
          const cursorRequest = resourceStore.openKeyCursor();
          cursorRequest.onsuccess = () => {
            const cursor = cursorRequest.result;
            if (!cursor) return;
            if (typeof cursor.primaryKey === 'string' && cacheResource(cursor.primaryKey)) {
              metadataStore.put({
                schemaVersion: 1,
                key: cursor.primaryKey,
                lastUsedAt: 0,
                byteLength: fallbackByteLength(cursor.primaryKey),
              } satisfies StaticDataCacheRecordMetadata);
            }
            cursor.continue();
          };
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
      if (!database || !cacheResource(key)) return undefined;
      rememberCurrentChain(key);
      return new Promise((resolve) => {
        let settled = false;
        let result: unknown | undefined;
        const settle = (): void => {
          if (settled) return;
          settled = true;
          resolve(result);
        };
        try {
          const transaction = database.transaction([RESOURCE_STORE, METADATA_STORE], 'readwrite');
          const resourceStore = transaction.objectStore(RESOURCE_STORE);
          const metadataStore = transaction.objectStore(METADATA_STORE);
          const request = resourceStore.get(key);
          request.onsuccess = () => {
            const record = request.result as PersistedStaticDataRecord | undefined;
            if (record?.schemaVersion !== 1 || record.key !== key) {
              resourceStore.delete(key);
              metadataStore.delete(key);
              return;
            }
            result = record.value;
            const metadataRequest = metadataStore.get(key);
            metadataRequest.onsuccess = () => {
              const metadata = metadataRequest.result;
              const byteLength = isRecordMetadata(metadata, key) && metadata.lastUsedAt > 0
                ? metadata.byteLength
                : estimateRecordByteLength(key, record.value);
              metadataStore.put({
                schemaVersion: 1,
                key,
                lastUsedAt: Date.now(),
                byteLength,
              } satisfies StaticDataCacheRecordMetadata);
            };
          };
          transaction.oncomplete = settle;
          transaction.onerror = settle;
          transaction.onabort = settle;
        } catch {
          settle();
        }
      });
    },

    async write(key, value, options = {}) {
      const database = await openDatabase();
      if (!database || !cacheResource(key)) return false;
      rememberCurrentChain(key);
      return new Promise((resolve) => {
        try {
          const transaction = database.transaction([RESOURCE_STORE, METADATA_STORE], 'readwrite');
          const resourceStore = transaction.objectStore(RESOURCE_STORE);
          const metadataStore = transaction.objectStore(METADATA_STORE);
          const metadata: StaticDataCacheRecordMetadata = {
            schemaVersion: 1,
            key,
            lastUsedAt: Date.now(),
            byteLength: estimateRecordByteLength(key, value, options.valueByteLength),
          };
          resourceStore.put({ schemaVersion: 1, key, value } satisfies PersistedStaticDataRecord);
          metadataStore.put(metadata);

          let resourceKeys: IDBValidKey[] | undefined;
          let metadataRecords: unknown[] | undefined;
          const prune = (): void => {
            if (!resourceKeys || !metadataRecords) return;
            const knownKeys = new Set<string>();
            for (const resourceKey of resourceKeys) {
              if (typeof resourceKey !== 'string' || !cacheResource(resourceKey)) {
                resourceStore.delete(resourceKey);
                if (typeof resourceKey === 'string') metadataStore.delete(resourceKey);
                continue;
              }
              knownKeys.add(resourceKey);
            }

            const metadataByKey = new Map<string, StaticDataCacheRecordMetadata>();
            for (const candidate of metadataRecords) {
              if (!isRecordMetadata(candidate) || !knownKeys.has(candidate.key)) {
                if (candidate && typeof candidate === 'object' && 'key' in candidate
                  && typeof candidate.key === 'string') {
                  metadataStore.delete(candidate.key);
                }
                continue;
              }
              metadataByKey.set(candidate.key, candidate);
            }
            for (const resourceKey of knownKeys) {
              if (metadataByKey.has(resourceKey)) continue;
              const backfilled: StaticDataCacheRecordMetadata = {
                schemaVersion: 1,
                key: resourceKey,
                lastUsedAt: 0,
                byteLength: fallbackByteLength(resourceKey),
              };
              metadataStore.put(backfilled);
              metadataByKey.set(resourceKey, backfilled);
            }

            const protectedKeys = [
              ...(options.protectedKeys ?? []),
              ...(currentChainId === undefined
                ? []
                : [`token-list:${currentChainId}`, `token-ranking:${currentChainId}`]),
              key,
            ];
            const evictedKeys = planStaticDataCacheEvictions([...metadataByKey.values()], {
              activeKeys: options.activeKeys,
              protectedKeys,
            });
            for (const evictedKey of evictedKeys) {
              resourceStore.delete(evictedKey);
              metadataStore.delete(evictedKey);
            }
          };
          const keysRequest = resourceStore.getAllKeys();
          keysRequest.onsuccess = () => {
            resourceKeys = keysRequest.result;
            prune();
          };
          const metadataRequest = metadataStore.getAll();
          metadataRequest.onsuccess = () => {
            metadataRecords = metadataRequest.result as unknown[];
            prune();
          };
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
          const transaction = database.transaction([RESOURCE_STORE, METADATA_STORE], 'readwrite');
          transaction.objectStore(RESOURCE_STORE).delete(key);
          transaction.objectStore(METADATA_STORE).delete(key);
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
    const migrated = await options.cache.write(options.key, parsed, {
      valueByteLength: utf8ByteLength(raw),
    }).catch(() => false);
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
  writeOptions?: StaticDataCacheWriteOptions;
}): Promise<void> {
  const persisted = await options.cache.write(
    options.key,
    options.value,
    options.writeOptions,
  ).catch(() => false);
  if (persisted) removeLegacyValue(options.legacyStorage, options.legacyKey);
}
