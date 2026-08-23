import {
  getSwapCacheDatabase,
  idbRequestResult,
  idbTransactionDone,
  SWAP_CACHE_UNIFIED_RATES_STORE,
} from '../../../features/swap/quote/swap-cache-database';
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
  const database = await getSwapCacheDatabase();
  if (!database) return;
  try {
    const transaction = database.transaction(SWAP_CACHE_UNIFIED_RATES_STORE, 'readwrite');
    transaction.objectStore(SWAP_CACHE_UNIFIED_RATES_STORE).put(value);
    await idbTransactionDone(transaction);
  } catch {
    // Persistent display rates are optional; current quote state remains authoritative.
  }
}

export async function getUnifiedRate(identity: UnifiedRateIdentity): Promise<QuoteRate | undefined> {
  const id = buildUnifiedRateKey(identity);
  const cached = memory.get(id);
  if (cached) return cached.rate;
  const database = await getSwapCacheDatabase();
  if (!database) return undefined;
  try {
    const transaction = database.transaction(SWAP_CACHE_UNIFIED_RATES_STORE, 'readonly');
    const value = await idbRequestResult<UnifiedRateRecord | undefined>(
      transaction.objectStore(SWAP_CACHE_UNIFIED_RATES_STORE).get(id),
    );
    await idbTransactionDone(transaction);
    if (value) memory.set(id, value);
    return value?.rate;
  } catch {
    return undefined;
  }
}
