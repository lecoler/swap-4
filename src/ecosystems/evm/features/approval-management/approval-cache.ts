import type { Address } from '../../domains/routefi/types';
import type { ExternalApprovalCandidate, GoPlusApprovalSnapshotData } from './goplus-approval-provider';

const DATABASE_NAME = 'w.approvalManagement.v1';
const DATABASE_VERSION = 1;
const SNAPSHOT_STORE = 'approval-snapshots';
const OPEN_TIMEOUT_MS = 1_000;
export const APPROVAL_CACHE_SCHEMA_VERSION = 1;
export const APPROVAL_CACHE_FRESH_TTL_MS = 10 * 60 * 1_000;
export const APPROVAL_CACHE_MAX_STALE_MS = 24 * 60 * 60 * 1_000;

export interface ApprovalCacheSnapshot extends GoPlusApprovalSnapshotData {
  key: string;
  chainId: number;
  account: Address;
  fetchedAt: number;
  candidates: ExternalApprovalCandidate[];
  schemaVersion: number;
}

export interface ApprovalCacheReadResult {
  snapshot: ApprovalCacheSnapshot;
  freshness: 'fresh' | 'stale';
}

const memoryCache = new Map<string, ApprovalCacheSnapshot>();
let databasePromise: Promise<IDBDatabase | undefined> | undefined;

export function buildApprovalCacheKey(chainId: number, account: Address): string {
  return `${APPROVAL_CACHE_SCHEMA_VERSION}:${chainId}:${account.toLowerCase()}`;
}

export function resolveApprovalCacheFreshness(
  now: number,
  fetchedAt: number,
): 'fresh' | 'stale' | 'expired' {
  const age = Math.max(0, now - fetchedAt);
  if (age <= APPROVAL_CACHE_FRESH_TTL_MS) return 'fresh';
  if (age <= APPROVAL_CACHE_MAX_STALE_MS) return 'stale';
  return 'expired';
}

function openDatabase(): Promise<IDBDatabase | undefined> {
  databasePromise ??= new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(undefined);
      return;
    }
    let settled = false;
    const settle = (database?: IDBDatabase) => {
      if (settled) return;
      settled = true;
      globalThis.clearTimeout(timeout);
      resolve(database);
    };
    const timeout = globalThis.setTimeout(() => settle(undefined), OPEN_TIMEOUT_MS);
    try {
      const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains(SNAPSHOT_STORE)) {
          database.createObjectStore(SNAPSHOT_STORE, { keyPath: 'key' });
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

async function readPersistentSnapshot(key: string): Promise<ApprovalCacheSnapshot | undefined> {
  const database = await openDatabase();
  if (!database) return undefined;
  return new Promise((resolve) => {
    try {
      const transaction = database.transaction(SNAPSHOT_STORE, 'readonly');
      const request = transaction.objectStore(SNAPSHOT_STORE).get(key);
      request.onsuccess = () => resolve(request.result as ApprovalCacheSnapshot | undefined);
      request.onerror = () => resolve(undefined);
      transaction.onabort = () => resolve(undefined);
    } catch {
      resolve(undefined);
    }
  });
}

async function deletePersistentSnapshot(key: string): Promise<void> {
  const database = await openDatabase();
  if (!database) return;
  await new Promise<void>((resolve) => {
    try {
      const transaction = database.transaction(SNAPSHOT_STORE, 'readwrite');
      transaction.objectStore(SNAPSHOT_STORE).delete(key);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => resolve();
      transaction.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function readApprovalCache(
  chainId: number,
  account: Address,
  now = Date.now(),
): Promise<ApprovalCacheReadResult | undefined> {
  const key = buildApprovalCacheKey(chainId, account);
  const snapshot = memoryCache.get(key) ?? await readPersistentSnapshot(key);
  if (!snapshot
    || snapshot.schemaVersion !== APPROVAL_CACHE_SCHEMA_VERSION
    || snapshot.chainId !== chainId
    || snapshot.account.toLowerCase() !== account.toLowerCase()) return undefined;
  const freshness = resolveApprovalCacheFreshness(now, snapshot.fetchedAt);
  if (freshness === 'expired') {
    memoryCache.delete(key);
    void deletePersistentSnapshot(key);
    return undefined;
  }
  memoryCache.set(key, snapshot);
  return { snapshot, freshness };
}

export async function writeApprovalCache(snapshot: ApprovalCacheSnapshot): Promise<void> {
  memoryCache.set(snapshot.key, snapshot);
  const database = await openDatabase();
  if (!database) return;
  await new Promise<void>((resolve) => {
    try {
      const transaction = database.transaction(SNAPSHOT_STORE, 'readwrite');
      transaction.objectStore(SNAPSHOT_STORE).put(snapshot);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => resolve();
      transaction.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

export function clearApprovalCacheForTests(): void {
  memoryCache.clear();
  databasePromise = undefined;
}
