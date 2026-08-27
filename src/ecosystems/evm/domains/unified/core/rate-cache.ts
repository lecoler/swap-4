import {
  getSwapCacheDatabase,
  idbRequestResult,
  idbTransactionDone,
  scheduleUnifiedSwapCacheMaintenance,
  SWAP_CACHE_UNIFIED_RATES_STORE,
} from '../../../features/swap/quote/swap-cache-database';
import {
  isUnifiedCacheTimestampFresh,
  selectUnifiedCacheDeletionIds,
  UNIFIED_RATE_MAX_RECORDS_PER_CHAIN,
  UNIFIED_RATE_RETENTION_MS,
} from '../../../features/swap/quote/unified-cache-retention';
import type { QuoteRate } from '../../../features/swap/quote/quote-estimate';

export interface UnifiedRateIdentity {
  chainId: number;
  protocolVersion: string;
  profileRevision: string;
  tokenIn: string;
  tokenOut: string;
  quoteSide: 'EXACT_INPUT' | 'EXACT_OUTPUT';
}

interface UnifiedRateRecord {
  id: string;
  identity: UnifiedRateIdentity;
  rate: QuoteRate;
  lastUsedAt: number;
}

const memory = new Map<string, UnifiedRateRecord>();

function trimMemory(chainId: number, now = Date.now()): void {
  const entries = [...memory.values()]
    .filter((record) => record.identity.chainId === chainId)
    .map((record) => ({ id: record.id, chainId, timestamp: record.lastUsedAt }));
  for (const id of selectUnifiedCacheDeletionIds(entries, {
    maxRecordsPerChain: UNIFIED_RATE_MAX_RECORDS_PER_CHAIN,
    maxAgeMs: UNIFIED_RATE_RETENTION_MS,
  }, now)) memory.delete(id);
}

export function buildUnifiedRateKey(identity: UnifiedRateIdentity): string {
  return [
    identity.chainId,
    'unified-rate',
    identity.protocolVersion,
    identity.profileRevision,
    identity.tokenIn.toLowerCase(),
    identity.tokenOut.toLowerCase(),
    identity.quoteSide,
  ].join(':');
}

export async function setUnifiedRate(identity: UnifiedRateIdentity, rate: QuoteRate): Promise<void> {
  const value: UnifiedRateRecord = {
    id: buildUnifiedRateKey(identity),
    identity,
    rate,
    lastUsedAt: Date.now(),
  };
  memory.set(value.id, value);
  trimMemory(identity.chainId, value.lastUsedAt);
  const database = await getSwapCacheDatabase();
  if (!database) return;
  try {
    const transaction = database.transaction(SWAP_CACHE_UNIFIED_RATES_STORE, 'readwrite');
    transaction.objectStore(SWAP_CACHE_UNIFIED_RATES_STORE).put(value);
    await idbTransactionDone(transaction);
    scheduleUnifiedSwapCacheMaintenance(database);
  } catch {
    // Persistent display rates are optional; current quote state remains authoritative.
  }
}

export async function getUnifiedRate(identity: UnifiedRateIdentity): Promise<QuoteRate | undefined> {
  const id = buildUnifiedRateKey(identity);
  const now = Date.now();
  const cached = memory.get(id);
  if (cached) {
    if (isUnifiedCacheTimestampFresh(cached.lastUsedAt, UNIFIED_RATE_RETENTION_MS, now)) {
      cached.lastUsedAt = now;
      return cached.rate;
    }
    memory.delete(id);
  }
  const database = await getSwapCacheDatabase();
  if (!database) return undefined;
  scheduleUnifiedSwapCacheMaintenance(database);
  try {
    const transaction = database.transaction(SWAP_CACHE_UNIFIED_RATES_STORE, 'readwrite');
    const transactionDone = idbTransactionDone(transaction);
    const store = transaction.objectStore(SWAP_CACHE_UNIFIED_RATES_STORE);
    const value = await idbRequestResult<UnifiedRateRecord | undefined>(
      store.get(id),
    );
    if (
      value?.identity?.chainId !== identity.chainId
      || !isUnifiedCacheTimestampFresh(value.lastUsedAt, UNIFIED_RATE_RETENTION_MS, now)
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
    return value.rate;
  } catch {
    return undefined;
  }
}
