import type { HandlerTaxResult } from './handler-tax-rules';

const DATABASE_NAME = 'w.handlerTaxCache.v1';
const DATABASE_VERSION = 1;
const EVIDENCE_STORE = 'evidence';
const HINT_STORE = 'hints';
const OPEN_TIMEOUT_MS = 1_000;
const MAX_ENTRIES_PER_CHAIN = 64;
const MAX_ENTRIES = 128;

export interface PersistedHandlerTaxEvidence {
  key: string;
  hintKey: string;
  chainId: number;
  result: HandlerTaxResult;
  measuredAt: number;
  trustedUntil: number;
  bootstrapUntil: number;
  displayUntil: number;
  lastUsedAt: number;
  schemaVersion: number;
}

export interface PersistedHandlerTaxHint {
  key: string;
  chainId: number;
  latestEvidenceKey: string;
  result: HandlerTaxResult;
  measuredAt: number;
  bootstrapUntil: number;
  displayUntil: number;
  lastUsedAt: number;
  schemaVersion: number;
}

let databasePromise: Promise<IDBDatabase | undefined> | undefined;
let writerQueue: Promise<void> = Promise.resolve();
let cleanupScheduled = false;

function openDatabase(): Promise<IDBDatabase | undefined> {
  if (databasePromise) return databasePromise;
  databasePromise = new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(undefined);
      return;
    }
    let settled = false;
    const settle = (database?: IDBDatabase) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      resolve(database);
    };
    const timeout = setTimeout(() => settle(undefined), OPEN_TIMEOUT_MS);
    try {
      const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains(EVIDENCE_STORE)) {
          const store = database.createObjectStore(EVIDENCE_STORE, { keyPath: 'key' });
          store.createIndex('chainId', 'chainId');
          store.createIndex('lastUsedAt', 'lastUsedAt');
        }
        if (!database.objectStoreNames.contains(HINT_STORE)) {
          const store = database.createObjectStore(HINT_STORE, { keyPath: 'key' });
          store.createIndex('chainId', 'chainId');
          store.createIndex('lastUsedAt', 'lastUsedAt');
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
}

async function pointRead<T>(storeName: string, key: string): Promise<T | undefined> {
  const database = await openDatabase();
  if (!database) return undefined;
  return new Promise((resolve) => {
    try {
      const transaction = database.transaction(storeName, 'readonly');
      const request = transaction.objectStore(storeName).get(key);
      request.onsuccess = () => resolve(request.result as T | undefined);
      request.onerror = () => resolve(undefined);
      transaction.onabort = () => resolve(undefined);
    } catch {
      resolve(undefined);
    }
  });
}

export function readPersistedHandlerTaxEvidence(key: string): Promise<PersistedHandlerTaxEvidence | undefined> {
  return pointRead<PersistedHandlerTaxEvidence>(EVIDENCE_STORE, key);
}

export function readPersistedHandlerTaxHint(key: string): Promise<PersistedHandlerTaxHint | undefined> {
  return pointRead<PersistedHandlerTaxHint>(HINT_STORE, key);
}

function writeRecords(evidence: PersistedHandlerTaxEvidence, hint: PersistedHandlerTaxHint): Promise<void> {
  return openDatabase().then((database) => {
    if (!database) return;
    return new Promise<void>((resolve) => {
      try {
        const transaction = database.transaction([EVIDENCE_STORE, HINT_STORE], 'readwrite');
        transaction.objectStore(EVIDENCE_STORE).put(evidence);
        transaction.objectStore(HINT_STORE).put(hint);
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => resolve();
        transaction.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
  });
}

export function queuePersistedHandlerTaxWrite(
  evidence: PersistedHandlerTaxEvidence,
  hint: PersistedHandlerTaxHint,
): void {
  writerQueue = writerQueue
    .then(() => writeRecords(evidence, hint), () => writeRecords(evidence, hint))
    .then(scheduleCleanup, scheduleCleanup);
}

function scheduleCleanup(): void {
  if (cleanupScheduled) return;
  cleanupScheduled = true;
  const run = () => {
    cleanupScheduled = false;
    void cleanupEvidence();
  };
  if (typeof requestIdleCallback === 'function') requestIdleCallback(run, { timeout: 2_000 });
  else setTimeout(run, 250);
}

async function cleanupEvidence(): Promise<void> {
  const database = await openDatabase();
  if (!database) return;
  const records = await new Promise<PersistedHandlerTaxEvidence[]>((resolve) => {
    try {
      const transaction = database.transaction(EVIDENCE_STORE, 'readonly');
      const request = transaction.objectStore(EVIDENCE_STORE).getAll();
      request.onsuccess = () => resolve((request.result ?? []) as PersistedHandlerTaxEvidence[]);
      request.onerror = () => resolve([]);
      transaction.onabort = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
  if (!records.length) return;
  const currentTime = Date.now();
  const keep = records
    .filter((record) => Number.isFinite(record.displayUntil) && record.displayUntil > currentTime)
    .sort((left, right) => right.lastUsedAt - left.lastUsedAt);
  const perChainCounts = new Map<number, number>();
  const keepKeys = new Set<string>();
  for (const record of keep) {
    const count = perChainCounts.get(record.chainId) ?? 0;
    if (keepKeys.size >= MAX_ENTRIES || count >= MAX_ENTRIES_PER_CHAIN) continue;
    keepKeys.add(record.key);
    perChainCounts.set(record.chainId, count + 1);
  }
  const deleteKeys = records.filter((record) => !keepKeys.has(record.key)).map((record) => record.key);
  if (!deleteKeys.length) return;
  await new Promise<void>((resolve) => {
    try {
      const transaction = database.transaction(EVIDENCE_STORE, 'readwrite');
      const store = transaction.objectStore(EVIDENCE_STORE);
      deleteKeys.forEach((key) => store.delete(key));
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => resolve();
      transaction.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

export function resetHandlerTaxPersistentCacheForTests(): void {
  databasePromise = undefined;
  writerQueue = Promise.resolve();
  cleanupScheduled = false;
}
