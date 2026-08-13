import { SOLANA_EXPLORER_URL } from './config';
import { solanaTradeHistoryKey } from '../../../shared/storage/local-storage-solana-keys';
import { writeLocalStorageValue } from '../../../shared/storage/local-storage-cache-recovery';

export type SolanaHistoryType = 'swap' | 'wrap' | 'unwrap';
export type SolanaHistoryStatus = 'submitted' | 'success' | 'failed';

export interface SolanaTradeRecord {
  id: string;
  wallet: string;
  type: SolanaHistoryType;
  status: SolanaHistoryStatus;
  createdAt: number;
  updatedAt: number;
  tokenInSymbol?: string;
  tokenOutSymbol?: string;
  amountIn?: string;
  amountOut?: string;
  routeLabel?: string;
  signature?: string;
}

const MAX_HISTORY_RECORDS = 50;

function historyKey(wallet: string): string {
  return solanaTradeHistoryKey(wallet);
}

export function solanaExplorerTxUrl(signature: string): string {
  return `${SOLANA_EXPLORER_URL}/tx/${signature}`;
}

export function readSolanaTradeHistory(wallet: string, storage: Pick<Storage, 'getItem'> = localStorage): SolanaTradeRecord[] {
  const raw = storage.getItem(historyKey(wallet));
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as SolanaTradeRecord[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function writeSolanaTradeRecord(
  record: SolanaTradeRecord,
  storage: Storage = localStorage,
): SolanaTradeRecord[] {
  const next = [
    record,
    ...readSolanaTradeHistory(record.wallet, storage).filter((item) => item.id !== record.id),
  ].slice(0, MAX_HISTORY_RECORDS);
  writeLocalStorageValue(storage, historyKey(record.wallet), JSON.stringify(next));
  return next;
}

export function clearSolanaTradeHistory(wallet: string, storage: Pick<Storage, 'removeItem'> = localStorage): void {
  storage.removeItem(historyKey(wallet));
}
