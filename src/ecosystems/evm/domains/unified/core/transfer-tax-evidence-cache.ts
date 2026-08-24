import {
  getSwapCacheDatabase,
  idbRequestResult,
  idbTransactionDone,
  SWAP_CACHE_UNIFIED_SIMULATOR_EVIDENCE_STORE,
} from '../../../features/swap/quote/swap-cache-database';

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
  const current = memory.get(key);
  if (current && Date.now() - current.observedAt <= maxAgeMs) return current.evidence as T;
  const database = await getSwapCacheDatabase();
  if (!database) return undefined;
  try {
    const transaction = database.transaction(SWAP_CACHE_UNIFIED_SIMULATOR_EVIDENCE_STORE, 'readonly');
    const value = await idbRequestResult<UnifiedTransferTaxEvidenceRecord<T> | undefined>(
      transaction.objectStore(SWAP_CACHE_UNIFIED_SIMULATOR_EVIDENCE_STORE).get(key),
    );
    await idbTransactionDone(transaction);
    if (!value || Date.now() - value.observedAt > maxAgeMs) return undefined;
    memory.set(key, value);
    return value.evidence;
  } catch {
    return undefined;
  }
}

export async function writeUnifiedTransferTaxEvidence<T>(
  value: UnifiedTransferTaxEvidenceRecord<T>,
): Promise<void> {
  memory.set(value.id, value);
  const database = await getSwapCacheDatabase();
  if (!database) return;
  try {
    const transaction = database.transaction(SWAP_CACHE_UNIFIED_SIMULATOR_EVIDENCE_STORE, 'readwrite');
    transaction.objectStore(SWAP_CACHE_UNIFIED_SIMULATOR_EVIDENCE_STORE).put(value);
    await idbTransactionDone(transaction);
  } catch {
    // Transfer-tax evidence is opportunistic and never blocks swap behavior.
  }
}

export function clearUnifiedTransferTaxEvidenceCacheForTests(): void {
  memory.clear();
}
