import {
  getSwapCacheDatabase,
  idbRequestResult,
  idbTransactionDone,
  scheduleUnifiedSwapCacheMaintenance,
  SWAP_CACHE_UNIFIED_ROUTES_STORE,
} from '../../quotes/cache/swap-cache-database';
import {
  isUnifiedCacheTimestampFresh,
  selectUnifiedCacheDeletionIds,
  UNIFIED_ROUTE_MAX_RECORDS_PER_CHAIN,
  UNIFIED_ROUTE_RETENTION_MS,
} from '../../quotes/cache/unified-cache-retention';
import type { UnifiedExactOutputPlan, UnifiedExecutionPlan, UnifiedQuoteSide, UnifiedTradeMode } from './types';

export interface UnifiedRouteCacheIdentity {
  chainId: number;
  protocolVersion: string;
  quoteFacade: `0x${string}`;
  executor: `0x${string}`;
  tokenIn: `0x${string}`;
  tokenOut: `0x${string}`;
  quoteSide: UnifiedQuoteSide;
  mode: UnifiedTradeMode;
  profileRevision: string;
  abiAdapterRevision: string;
  /** 展示市价独立寻路；省略时保留现有交易缓存身份。 */
  purpose?: 'market-price';
}

export interface UnifiedRouteCacheRecord {
  id: string;
  identity: UnifiedRouteCacheIdentity;
  plan: UnifiedExecutionPlan | UnifiedExactOutputPlan;
  routeHash: `0x${string}`;
  origin: 'trade' | 'price-lens';
  lastUsedAt: number;
  lastPriceBestDiscoveredAt?: number;
  /** 最近一次按用户金额发起完整寻路的金额身份；旧缓存缺失时必须重新完整寻路。 */
  lastBestDiscoveryAmountKey?: string;
  /** 完整寻路无论成功或失败都记录尝试时间，避免同一金额按区块周期重复打满寻路。 */
  lastBestDiscoveryAttemptedAt?: number;
  lastExecutionQuoteAt?: number;
}

export interface UnifiedRouteCacheRequest {
  key: string;
  generation: number;
}

export interface UnifiedRouteCacheMutationOptions {
  request?: UnifiedRouteCacheRequest;
}

export type UnifiedRouteCacheMutationResult = 'committed' | 'superseded' | 'trade-protected';

const memory = new Map<string, UnifiedRouteCacheRecord>();
const requestGenerations = new Map<string, number>();
const writerQueues = new Map<string, Promise<void>>();

export function buildUnifiedRouteCacheKey(identity: UnifiedRouteCacheIdentity): string {
  return [
    identity.chainId,
    'unified',
    identity.protocolVersion,
    identity.quoteFacade.toLowerCase(),
    identity.executor.toLowerCase(),
    identity.tokenIn.toLowerCase(),
    identity.tokenOut.toLowerCase(),
    identity.quoteSide,
    identity.mode,
    identity.profileRevision,
    identity.abiAdapterRevision,
    ...(identity.purpose ? [identity.purpose] : []),
  ].join(':');
}

export async function getUnifiedRouteCache(
  identity: UnifiedRouteCacheIdentity,
): Promise<UnifiedRouteCacheRecord | undefined> {
  const id = buildUnifiedRouteCacheKey(identity);
  const now = Date.now();
  const inMemory = memory.get(id);
  if (inMemory) {
    if (isUnifiedCacheTimestampFresh(inMemory.lastUsedAt, UNIFIED_ROUTE_RETENTION_MS, now)) {
      inMemory.lastUsedAt = now;
      return inMemory;
    }
    memory.delete(id);
  }
  const database = await getSwapCacheDatabase();
  if (!database) return undefined;
  scheduleUnifiedSwapCacheMaintenance(database);
  try {
    const transaction = database.transaction(SWAP_CACHE_UNIFIED_ROUTES_STORE, 'readwrite');
    const transactionDone = idbTransactionDone(transaction);
    const store = transaction.objectStore(SWAP_CACHE_UNIFIED_ROUTES_STORE);
    const value = await idbRequestResult<UnifiedRouteCacheRecord | undefined>(
      store.get(id),
    );
    if (
      value?.identity?.chainId !== identity.chainId
      || !isUnifiedCacheTimestampFresh(value.lastUsedAt, UNIFIED_ROUTE_RETENTION_MS, now)
    ) {
      if (value) store.delete(id);
      await transactionDone;
      return undefined;
    }
    value.lastUsedAt = now;
    store.put(value);
    await transactionDone;
    memory.set(id, value);
    trimMemory(identity.chainId, now);
    return value;
  } catch {
    return undefined;
  }
}

export function beginUnifiedRouteCacheRequest(
  identity: UnifiedRouteCacheIdentity,
): UnifiedRouteCacheRequest {
  const key = buildUnifiedRouteCacheKey(identity);
  const generation = (requestGenerations.get(key) ?? 0) + 1;
  requestGenerations.set(key, generation);
  return { key, generation };
}

export function isUnifiedRouteCacheRequestCurrent(request: UnifiedRouteCacheRequest): boolean {
  return requestGenerations.get(request.key) === request.generation;
}

function requestCanMutate(id: string, request: UnifiedRouteCacheRequest | undefined): boolean {
  return !request || (request.key === id && isUnifiedRouteCacheRequestCurrent(request));
}

async function enqueueMutation<T>(id: string, task: () => Promise<T>): Promise<T> {
  const previous = writerQueues.get(id) ?? Promise.resolve();
  const current = previous.catch(() => undefined).then(task);
  const marker = current.then(() => undefined, () => undefined);
  writerQueues.set(id, marker);
  try {
    return await current;
  } finally {
    if (writerQueues.get(id) === marker) writerQueues.delete(id);
  }
}

export async function setUnifiedRouteCache(
  record: Omit<UnifiedRouteCacheRecord, 'id'>,
  options: UnifiedRouteCacheMutationOptions = {},
): Promise<UnifiedRouteCacheMutationResult> {
  const value: UnifiedRouteCacheRecord = {
    ...record,
    id: buildUnifiedRouteCacheKey(record.identity),
  };
  return enqueueMutation(value.id, async () => {
    if (!requestCanMutate(value.id, options.request)) return 'superseded';
    const current = memory.get(value.id);
    if (value.origin === 'price-lens' && current?.origin === 'trade') return 'trade-protected';

    const database = await getSwapCacheDatabase();
    if (!requestCanMutate(value.id, options.request)) return 'superseded';
    if (value.origin === 'trade') {
      // Once the current trade request reaches this commit point it becomes the valid
      // last-known-good route. A newer request that starts afterwards may replace it,
      // but cannot turn this completed result into a late writer.
      memory.set(value.id, value);
      trimMemory(record.identity.chainId);
      if (database) {
        try {
          const transaction = database.transaction(SWAP_CACHE_UNIFIED_ROUTES_STORE, 'readwrite');
          transaction.objectStore(SWAP_CACHE_UNIFIED_ROUTES_STORE).put(value);
          await idbTransactionDone(transaction);
          scheduleUnifiedSwapCacheMaintenance(database);
        } catch {
          // IndexedDB is optional; the current-session cache remains available.
        }
      }
      return 'committed';
    }

    if (database) {
      try {
        const transaction = database.transaction(SWAP_CACHE_UNIFIED_ROUTES_STORE, 'readwrite');
        const transactionDone = idbTransactionDone(transaction);
        const store = transaction.objectStore(SWAP_CACHE_UNIFIED_ROUTES_STORE);
        const persisted = await idbRequestResult<UnifiedRouteCacheRecord | undefined>(store.get(value.id));
        if (persisted?.origin === 'trade') {
          await transactionDone;
          memory.set(value.id, persisted);
          return 'trade-protected';
        }
        store.put(value);
        await transactionDone;
        scheduleUnifiedSwapCacheMaintenance(database);
      } catch {
        // IndexedDB is optional; use the same guarded current-session cache.
      }
    }

    if (value.origin === 'price-lens' && memory.get(value.id)?.origin === 'trade') {
      return 'trade-protected';
    }
    memory.set(value.id, value);
    trimMemory(record.identity.chainId);
    return 'committed';
  });
}

export async function deleteUnifiedRouteCache(
  identity: UnifiedRouteCacheIdentity,
  options: UnifiedRouteCacheMutationOptions = {},
): Promise<Exclude<UnifiedRouteCacheMutationResult, 'trade-protected'>> {
  const id = buildUnifiedRouteCacheKey(identity);
  return enqueueMutation(id, async () => {
    if (!requestCanMutate(id, options.request)) return 'superseded';
    const database = await getSwapCacheDatabase();
    if (!requestCanMutate(id, options.request)) return 'superseded';
    memory.delete(id);
    if (database) {
      try {
        const transaction = database.transaction(SWAP_CACHE_UNIFIED_ROUTES_STORE, 'readwrite');
        transaction.objectStore(SWAP_CACHE_UNIFIED_ROUTES_STORE).delete(id);
        await idbTransactionDone(transaction);
      } catch {
        // Preserve other stores and use memory-only mode when this store is unavailable.
      }
    }
    return 'committed';
  });
}

function trimMemory(chainId: number, now = Date.now()): void {
  const entries = [...memory.values()]
    .filter((record) => record.identity.chainId === chainId)
    .map((record) => ({ id: record.id, chainId, timestamp: record.lastUsedAt }));
  for (const id of selectUnifiedCacheDeletionIds(entries, {
    maxRecordsPerChain: UNIFIED_ROUTE_MAX_RECORDS_PER_CHAIN,
    maxAgeMs: UNIFIED_ROUTE_RETENTION_MS,
  }, now)) memory.delete(id);
}

export function clearUnifiedRouteCacheForTests(): void {
  memory.clear();
  requestGenerations.clear();
  writerQueues.clear();
}
