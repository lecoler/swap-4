import {
  getSwapCacheDatabase,
  idbRequestResult,
  idbTransactionDone,
  scheduleUnifiedSwapCacheMaintenance,
  SWAP_CACHE_UNIFIED_SIMULATOR_EVIDENCE_STORE,
} from '../../../features/swap/quote/swap-cache-database';
import {
  isUnifiedCacheTimestampFresh,
  selectUnifiedCacheDeletionIds,
  UNIFIED_EVIDENCE_MAX_RECORDS_PER_CHAIN,
  UNIFIED_EVIDENCE_RETENTION_MS,
} from '../../../features/swap/quote/unified-cache-retention';

export interface UnifiedTransferTaxEvidenceRecord<T> {
  id: string;
  chainId: number;
  profileRevision: string;
  abiAdapterRevision: string;
  simulator: string;
  quoteFacade: string;
  executor: string;
  token: string;
  recipient: string;
  fundingRevision: string;
  observedAt: number;
  evidence: T;
}

type UnifiedTransferTaxEvidenceIdentity = Omit<
  UnifiedTransferTaxEvidenceRecord<unknown>,
  'id' | 'observedAt' | 'evidence'
>;

const memory = new Map<string, UnifiedTransferTaxEvidenceRecord<unknown>>();

function trimMemory(chainId: number, now = Date.now()): void {
  const entries = [...memory.values()]
    .filter((record) => record.chainId === chainId)
    .map((record) => ({ id: record.id, chainId, timestamp: record.observedAt }));
  for (const id of selectUnifiedCacheDeletionIds(entries, {
    maxRecordsPerChain: UNIFIED_EVIDENCE_MAX_RECORDS_PER_CHAIN,
    maxAgeMs: UNIFIED_EVIDENCE_RETENTION_MS,
  }, now)) memory.delete(id);
}

export function buildUnifiedTransferTaxEvidenceKey(input: UnifiedTransferTaxEvidenceIdentity): string {
  return [
    input.chainId,
    'unified-transfer-tax',
    input.profileRevision,
    input.abiAdapterRevision,
    input.simulator.toLowerCase(),
    input.quoteFacade.toLowerCase(),
    input.executor.toLowerCase(),
    input.token.toLowerCase(),
    input.recipient.toLowerCase(),
    input.fundingRevision,
  ].join(':');
}

export async function readUnifiedTransferTaxEvidence<T>(
  key: string,
  maxAgeMs: number,
): Promise<T | undefined> {
  const now = Date.now();
  const current = memory.get(key);
  if (current) {
    if (isUnifiedCacheTimestampFresh(current.observedAt, maxAgeMs, now)) return current.evidence as T;
    memory.delete(key);
  }
  const database = await getSwapCacheDatabase();
  if (!database) return undefined;
  scheduleUnifiedSwapCacheMaintenance(database);
  try {
    const transaction = database.transaction(SWAP_CACHE_UNIFIED_SIMULATOR_EVIDENCE_STORE, 'readwrite');
    const transactionDone = idbTransactionDone(transaction);
    const store = transaction.objectStore(SWAP_CACHE_UNIFIED_SIMULATOR_EVIDENCE_STORE);
    const value = await idbRequestResult<UnifiedTransferTaxEvidenceRecord<T> | undefined>(
      store.get(key),
    );
    if (!value || !isUnifiedCacheTimestampFresh(value.observedAt, maxAgeMs, now)) {
      if (value) store.delete(key);
      await transactionDone;
      return undefined;
    }
    await transactionDone;
    memory.set(key, value);
    trimMemory(value.chainId, now);
    return value.evidence;
  } catch {
    return undefined;
  }
}

export async function writeUnifiedTransferTaxEvidence<T>(
  value: UnifiedTransferTaxEvidenceRecord<T>,
): Promise<void> {
  memory.set(value.id, value);
  trimMemory(value.chainId);
  const database = await getSwapCacheDatabase();
  if (!database) return;
  try {
    const transaction = database.transaction(SWAP_CACHE_UNIFIED_SIMULATOR_EVIDENCE_STORE, 'readwrite');
    transaction.objectStore(SWAP_CACHE_UNIFIED_SIMULATOR_EVIDENCE_STORE).put(value);
    await idbTransactionDone(transaction);
    scheduleUnifiedSwapCacheMaintenance(database);
  } catch {
    // Transfer-tax evidence is opportunistic and never blocks swap behavior.
  }
}

export function clearUnifiedTransferTaxEvidenceCacheForTests(): void {
  memory.clear();
}
