import {
  getSwapCacheDatabase,
  idbRequestResult,
  idbTransactionDone,
  SWAP_CACHE_UNIFIED_ROUTES_STORE,
} from '../../../features/swap/quote/swap-cache-database';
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
}

export interface UnifiedRouteCacheRecord {
  id: string;
  identity: UnifiedRouteCacheIdentity;
  plan: UnifiedExecutionPlan | UnifiedExactOutputPlan;
  routeHash: `0x${string}`;
  origin: 'trade' | 'price-lens';
  lastUsedAt: number;
  lastPriceBestDiscoveredAt?: number;
  lastExecutionQuoteAt?: number;
}

const MAX_RECORDS_PER_CHAIN = 48;
const memory = new Map<string, UnifiedRouteCacheRecord>();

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
  ].join(':');
}

export async function getUnifiedRouteCache(
  identity: UnifiedRouteCacheIdentity,
): Promise<UnifiedRouteCacheRecord | undefined> {
  const id = buildUnifiedRouteCacheKey(identity);
  const inMemory = memory.get(id);
  if (inMemory) {
    inMemory.lastUsedAt = Date.now();
    return inMemory;
  }
  const database = await getSwapCacheDatabase();
  if (!database) return undefined;
  try {
    const transaction = database.transaction(SWAP_CACHE_UNIFIED_ROUTES_STORE, 'readonly');
    const value = await idbRequestResult<UnifiedRouteCacheRecord | undefined>(
      transaction.objectStore(SWAP_CACHE_UNIFIED_ROUTES_STORE).get(id),
    );
    await idbTransactionDone(transaction);
    if (value?.identity.chainId === identity.chainId) memory.set(id, value);
    return value;
  } catch {
    return undefined;
  }
}

export async function setUnifiedRouteCache(
  record: Omit<UnifiedRouteCacheRecord, 'id'>,
): Promise<void> {
  const value: UnifiedRouteCacheRecord = {
    ...record,
    id: buildUnifiedRouteCacheKey(record.identity),
  };
  memory.set(value.id, value);
  trimMemory(record.identity.chainId);
  const database = await getSwapCacheDatabase();
  if (!database) return;
  try {
    const transaction = database.transaction(SWAP_CACHE_UNIFIED_ROUTES_STORE, 'readwrite');
    transaction.objectStore(SWAP_CACHE_UNIFIED_ROUTES_STORE).put(value);
    await idbTransactionDone(transaction);
  } catch {
    // IndexedDB is optional; the current-session cache remains available.
  }
}

export async function deleteUnifiedRouteCache(identity: UnifiedRouteCacheIdentity): Promise<void> {
  const id = buildUnifiedRouteCacheKey(identity);
  memory.delete(id);
  const database = await getSwapCacheDatabase();
  if (!database) return;
  try {
    const transaction = database.transaction(SWAP_CACHE_UNIFIED_ROUTES_STORE, 'readwrite');
    transaction.objectStore(SWAP_CACHE_UNIFIED_ROUTES_STORE).delete(id);
    await idbTransactionDone(transaction);
  } catch {
    // Preserve other stores and use memory-only mode when this store is unavailable.
  }
}

function trimMemory(chainId: number): void {
  const entries = [...memory.values()]
    .filter((record) => record.identity.chainId === chainId)
    .sort((left, right) => left.lastUsedAt - right.lastUsedAt);
  for (const record of entries.slice(0, Math.max(0, entries.length - MAX_RECORDS_PER_CHAIN))) {
    memory.delete(record.id);
  }
}

export function clearUnifiedRouteCacheForTests(): void {
  memory.clear();
}
