export const SWAP_CACHE_DB_NAME = 'w.swapCache.v2';
export const SWAP_CACHE_ROUTEFI_STORE = 'routefi';
export const SWAP_CACHE_V2_CHILD_STORE = 'v2-child';
export const SWAP_CACHE_BSC_INTERNAL_AGGREGATOR_STORE = 'bsc-internal-aggregator';
export const SWAP_CACHE_UNIFIED_ROUTES_STORE = 'unified-routes-v1';
export const SWAP_CACHE_UNIFIED_RATES_STORE = 'unified-rates-v1';
export const SWAP_CACHE_UNIFIED_SIMULATOR_EVIDENCE_STORE = 'unified-simulator-evidence-v1';

export const SWAP_CACHE_DATABASE_VERSION = 3;
const STORE_NAMES = [
  SWAP_CACHE_ROUTEFI_STORE,
  SWAP_CACHE_V2_CHILD_STORE,
  SWAP_CACHE_BSC_INTERNAL_AGGREGATOR_STORE,
  SWAP_CACHE_UNIFIED_ROUTES_STORE,
  SWAP_CACHE_UNIFIED_RATES_STORE,
  SWAP_CACHE_UNIFIED_SIMULATOR_EVIDENCE_STORE,
] as const;

let databasePromise: Promise<IDBDatabase | undefined> | undefined;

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
