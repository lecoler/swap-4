import {
  selectUnifiedCacheDeletionIds,
  UNIFIED_EVIDENCE_MAX_RECORDS_PER_CHAIN,
  UNIFIED_EVIDENCE_RETENTION_MS,
  UNIFIED_RATE_MAX_RECORDS_PER_CHAIN,
  UNIFIED_RATE_RETENTION_MS,
  UNIFIED_ROUTE_MAX_RECORDS_PER_CHAIN,
  UNIFIED_ROUTE_RETENTION_MS,
  type UnifiedCacheRetentionEntry,
} from './unified-cache-retention';

export const SWAP_CACHE_DB_NAME = 'w.swapCache.v2';
export const SWAP_CACHE_ROUTEFI_STORE = 'routefi';
export const SWAP_CACHE_V2_CHILD_STORE = 'v2-child';
export const SWAP_CACHE_UNIFIED_ROUTES_STORE = 'unified-routes-v1';
export const SWAP_CACHE_UNIFIED_RATES_STORE = 'unified-rates-v1';
export const SWAP_CACHE_UNIFIED_SIMULATOR_EVIDENCE_STORE = 'unified-simulator-evidence-v1';
export const SWAP_CACHE_AGGREGATOR_ROUTES_STORE = 'swap-aggregator-routes-v1';

export const SWAP_CACHE_POOL_IDENTITIES_STORE = 'swap-aggregator-pool-identities-v1';

export const SWAP_CACHE_DATABASE_VERSION = 5;
const STORE_NAMES = [
  SWAP_CACHE_ROUTEFI_STORE,
  SWAP_CACHE_V2_CHILD_STORE,
  SWAP_CACHE_UNIFIED_ROUTES_STORE,
  SWAP_CACHE_UNIFIED_RATES_STORE,
  SWAP_CACHE_UNIFIED_SIMULATOR_EVIDENCE_STORE,
  SWAP_CACHE_AGGREGATOR_ROUTES_STORE,
  SWAP_CACHE_POOL_IDENTITIES_STORE,
] as const;

let databasePromise: Promise<IDBDatabase | undefined> | undefined;
const maintenanceStates = new WeakMap<IDBDatabase, {
  running: boolean;
  scheduled: boolean;
  rerun: boolean;
}>();

function asObject(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' ? value as Record<string, unknown> : undefined;
}

function toRetentionEntry(
  value: unknown,
  chainIdPath: readonly string[],
  timestampField: string,
): UnifiedCacheRetentionEntry | undefined {
  const record = asObject(value);
  if (!record || typeof record.id !== 'string') return undefined;
  let chainIdContainer: Record<string, unknown> | undefined = record;
  for (const segment of chainIdPath) {
    chainIdContainer = asObject(chainIdContainer?.[segment]);
    if (!chainIdContainer) break;
  }
  return {
    id: record.id,
    chainId: Number(chainIdContainer?.chainId),
    timestamp: Number(record[timestampField]),
  };
}

async function runUnifiedSwapCacheMaintenance(database: IDBDatabase): Promise<void> {
  const storeNames = [
    SWAP_CACHE_UNIFIED_ROUTES_STORE,
    SWAP_CACHE_UNIFIED_RATES_STORE,
    SWAP_CACHE_UNIFIED_SIMULATOR_EVIDENCE_STORE,
  ] as const;
  if (storeNames.some((storeName) => !database.objectStoreNames.contains(storeName))) return;

  try {
    const now = Date.now();
    const transaction = database.transaction(storeNames, 'readwrite');
    const transactionDone = idbTransactionDone(transaction);
    const prune = (
      storeName: typeof storeNames[number],
      chainIdPath: readonly string[],
      timestampField: string,
      policy: { maxRecordsPerChain: number; maxAgeMs: number },
    ) => new Promise<void>((resolve, reject) => {
      const store = transaction.objectStore(storeName);
      const request = store.getAll();
      request.onsuccess = () => {
        const entries = (request.result as unknown[])
          .map((value) => toRetentionEntry(value, chainIdPath, timestampField))
          .filter((value): value is UnifiedCacheRetentionEntry => Boolean(value));
        for (const id of selectUnifiedCacheDeletionIds(entries, policy, now)) store.delete(id);
        resolve();
      };
      request.onerror = () => reject(request.error ?? new Error('Unified cache maintenance read failed'));
    });
    await Promise.all([
      prune(SWAP_CACHE_UNIFIED_ROUTES_STORE, ['identity'], 'lastUsedAt', {
        maxRecordsPerChain: UNIFIED_ROUTE_MAX_RECORDS_PER_CHAIN,
        maxAgeMs: UNIFIED_ROUTE_RETENTION_MS,
      }),
      prune(SWAP_CACHE_UNIFIED_RATES_STORE, ['identity'], 'lastUsedAt', {
        maxRecordsPerChain: UNIFIED_RATE_MAX_RECORDS_PER_CHAIN,
        maxAgeMs: UNIFIED_RATE_RETENTION_MS,
      }),
      prune(SWAP_CACHE_UNIFIED_SIMULATOR_EVIDENCE_STORE, [], 'observedAt', {
        maxRecordsPerChain: UNIFIED_EVIDENCE_MAX_RECORDS_PER_CHAIN,
        maxAgeMs: UNIFIED_EVIDENCE_RETENTION_MS,
      }),
    ]);
    await transactionDone;
  } catch {
    // Unified 持久化缓存是可选加速层，维护失败不得影响报价和交易。
  }
}

export function scheduleUnifiedSwapCacheMaintenance(database: IDBDatabase): void {
  const state = maintenanceStates.get(database) ?? { running: false, scheduled: false, rerun: false };
  maintenanceStates.set(database, state);
  if (state.scheduled) return;
  if (state.running) {
    state.rerun = true;
    return;
  }
  state.scheduled = true;
  const run = () => {
    state.scheduled = false;
    state.running = true;
    void runUnifiedSwapCacheMaintenance(database).finally(() => {
      state.running = false;
      if (!state.rerun) return;
      state.rerun = false;
      scheduleUnifiedSwapCacheMaintenance(database);
    });
  };
  if (typeof requestIdleCallback === 'function') requestIdleCallback(run, { timeout: 2_000 });
  else setTimeout(run, 250);
}

export function idbRequestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

export function idbTransactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () =>
      reject(transaction.error ?? new Error('IndexedDB transaction aborted'));
    transaction.onerror = () =>
      reject(transaction.error ?? new Error('IndexedDB transaction failed'));
  });
}

export function getSwapCacheDatabase(): Promise<IDBDatabase | undefined> {
  databasePromise ??= new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(undefined);
      return;
    }
    let abandoned = false;
    const request = indexedDB.open(SWAP_CACHE_DB_NAME, SWAP_CACHE_DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      for (const storeName of STORE_NAMES) {
        if (!database.objectStoreNames.contains(storeName)) {
          database.createObjectStore(storeName, { keyPath: 'id' });
        }
      }
      const identities = request.transaction!.objectStore(SWAP_CACHE_POOL_IDENTITIES_STORE);
      if (!identities.indexNames.contains('pair')) identities.createIndex('pair', 'scopePair');
      if (!identities.indexNames.contains('recency')) identities.createIndex('recency', ['chainId', 'lastUsedAt']);
    };
    request.onsuccess = async () => {
      const database = request.result;
      if (abandoned) {
        database.close();
        return;
      }
      database.onversionchange = () => database.close();
      try {
        const transaction = database.transaction(
          SWAP_CACHE_ROUTEFI_STORE,
          'readwrite',
        );
        const store = transaction.objectStore(SWAP_CACHE_ROUTEFI_STORE);
        store.put({ id: '__bigint_probe__', value: 1n });
        store.delete('__bigint_probe__');
        await idbTransactionDone(transaction);
        resolve(database);
      } catch {
        database.close();
        resolve(undefined);
      }
    };
    request.onerror = () => resolve(undefined);
    request.onblocked = () => {
      abandoned = true;
      resolve(undefined);
    };
  });
  return databasePromise;
}

export function clearSwapCacheDatabaseConnectionForTests(): void {
  databasePromise = undefined;
}
