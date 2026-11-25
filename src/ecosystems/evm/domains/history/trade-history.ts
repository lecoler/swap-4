import type { RiskSeverity } from '../risk/token-risk';
import type { TradeExecutionPriceSide } from './trade-execution-price';
import { evmTradeHistoryKey } from '../../../../shared/storage/local-storage-evm-keys';
import { writeLocalStorageValue } from '../../../../shared/storage/local-storage-cache-recovery';

export type TradeStatus = 'submitted' | 'success' | 'failed';
export type TxHistoryType =
  | 'swap'
  | 'wrap'
  | 'unwrap'
  | 'approve'
  | 'batch'
  | 'add-liquidity'
  | 'remove-liquidity'
  | 'collect-yield'
  | 'burn-position';

export interface TradeRecord {
  id: string;
  chainId: number;
  wallet: string;
  status: TradeStatus;
  type?: TxHistoryType;
  title?: string;
  description?: string;
  tokenInSymbol?: string;
  tokenOutSymbol?: string;
  amountIn?: string;
  amountOut?: string;
  executionPriceTokenSymbol?: string;
  executionPriceSide?: TradeExecutionPriceSide;
  executionPriceUsd?: number;
  routeLabel?: string;
  routeProtocols?: string[];
  batchId?: string;
  txHash?: `0x${string}`;
  riskSeverity?: RiskSeverity;
  recipient?: string;
  createdAt: number;
}

const MAX_HISTORY_RECORDS = 50;

function storage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export function tradeHistoryKey(chainId: number, wallet: string): string {
  return evmTradeHistoryKey(chainId, wallet);
}

export function readTradeHistory(chainId: number, wallet: string): TradeRecord[] {
  const store = storage();
  if (!store) return [];
  try {
    const raw = store.getItem(tradeHistoryKey(chainId, wallet));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as TradeRecord[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveTradeRecord(record: TradeRecord): TradeRecord[] {
  const store = storage();
  const next = [
    record,
    ...readTradeHistory(record.chainId, record.wallet).filter((item) => item.id !== record.id),
  ].slice(0, MAX_HISTORY_RECORDS);
  // 交易记录只保存非敏感展示数据，并按钱包地址与链隔离。
  if (store) writeLocalStorageValue(store, tradeHistoryKey(record.chainId, record.wallet), JSON.stringify(next));
  return next;
}

export function clearTradeHistory(chainId: number, wallet: string): void {
  storage()?.removeItem(tradeHistoryKey(chainId, wallet));
}
