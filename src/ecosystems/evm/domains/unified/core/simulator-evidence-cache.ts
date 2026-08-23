import {
  getSwapCacheDatabase,
  idbRequestResult,
  idbTransactionDone,
  SWAP_CACHE_UNIFIED_SIMULATOR_EVIDENCE_STORE,
} from '../../../features/swap/quote/swap-cache-database';

export interface UnifiedSimulatorEvidenceRecord<T> {
  id: string;
  chainId: number;
  profileRevision: string;
  simulator: string;
  tokenIn: string;
  tokenOut: string;
  routeHash: string;
  observedAt: number;
  evidence: T;
}

const memory = new Map<string, UnifiedSimulatorEvidenceRecord<unknown>>();

export function buildUnifiedSimulatorEvidenceKey(input: Omit<
  UnifiedSimulatorEvidenceRecord<unknown>,
  'id' | 'observedAt' | 'evidence'
>): string {
  return [
    input.chainId,
    'unified-simulator',
    input.profileRevision,
    input.simulator.toLowerCase(),
    input.tokenIn.toLowerCase(),
    input.tokenOut.toLowerCase(),
    input.routeHash.toLowerCase(),
  ].join(':');
}

export async function readUnifiedSimulatorEvidence<T>(
  key: string,
  maxAgeMs: number,
): Promise<T | undefined> {
  const current = memory.get(key);
  if (current && Date.now() - current.observedAt <= maxAgeMs) return current.evidence as T;
  const database = await getSwapCacheDatabase();
  if (!database) return undefined;
  try {
    const transaction = database.transaction(SWAP_CACHE_UNIFIED_SIMULATOR_EVIDENCE_STORE, 'readonly');
    const value = await idbRequestResult<UnifiedSimulatorEvidenceRecord<T> | undefined>(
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

export async function writeUnifiedSimulatorEvidence<T>(
  value: UnifiedSimulatorEvidenceRecord<T>,
): Promise<void> {
  memory.set(value.id, value);
  const database = await getSwapCacheDatabase();
  if (!database) return;
  try {
    const transaction = database.transaction(SWAP_CACHE_UNIFIED_SIMULATOR_EVIDENCE_STORE, 'readwrite');
    transaction.objectStore(SWAP_CACHE_UNIFIED_SIMULATOR_EVIDENCE_STORE).put(value);
    await idbTransactionDone(transaction);
  } catch {
    // Evidence is opportunistic; a failed persistence write never blocks quoting.
  }
}
