import type { TradeRecord } from '../history/trade-history';
import type { TxPayload } from '../trading/types';
import {
  routefiSubmissionKey,
  unifiedSubmissionKey,
  aggregatorSubmissionKey,
} from '../../../../shared/storage/local-storage-evm-keys';
import { writeLocalStorageValue } from '../../../../shared/storage/local-storage-cache-recovery';

const MAX_PENDING_SUBMISSIONS = 20;
const PENDING_SUBMISSION_TTL_MS = 24 * 60 * 60 * 1000;

export type OnchainSubmissionNamespace = 'routefi' | 'unified' | 'swap-aggregator';

export type PendingOnchainSubmission =
  | {
      kind: 'approval';
      id: string;
      chainId: number;
      wallet: `0x${string}`;
      txHash: `0x${string}`;
      approveTx: TxPayload;
      context: {
        quoteKey: string;
        tokenInAddress: `0x${string}`;
        tokenOutAddress: `0x${string}`;
      };
      record: TradeRecord;
      createdAt: number;
    }
  | {
      kind: 'batch';
      id: string;
      chainId: number;
      wallet: `0x${string}`;
      batchId: string;
      context?: {
        tokenInAddress: `0x${string}`;
        spender: `0x${string}`;
      };
      record: TradeRecord;
      createdAt: number;
    };

function storage(): Storage | null {
  return typeof localStorage === 'undefined' ? null : localStorage;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function hasRecordShape(value: unknown): value is TradeRecord {
  if (!isRecord(value)) return false;
  return typeof value.id === 'string'
    && typeof value.chainId === 'number'
    && typeof value.wallet === 'string'
    && (value.status === 'submitted' || value.status === 'success' || value.status === 'failed')
    && typeof value.createdAt === 'number';
}

function isPendingEntry(value: unknown, chainId: number, wallet: string): value is PendingOnchainSubmission {
  if (!isRecord(value)
    || (value.kind !== 'approval' && value.kind !== 'batch')
    || typeof value.id !== 'string'
    || value.chainId !== chainId
    || typeof value.wallet !== 'string'
    || value.wallet.toLowerCase() !== wallet.toLowerCase()
    || typeof value.createdAt !== 'number'
    || !hasRecordShape(value.record)) {
    return false;
  }
  if (value.record.id !== value.id
    || value.record.chainId !== chainId
    || value.record.wallet.toLowerCase() !== wallet.toLowerCase()) {
    return false;
  }
  if (value.kind === 'batch') {
    return typeof value.batchId === 'string'
      && (value.context === undefined
        || (isRecord(value.context)
          && typeof value.context.tokenInAddress === 'string'
          && typeof value.context.spender === 'string'));
  }
  return typeof value.txHash === 'string'
    && isRecord(value.approveTx)
    && isRecord(value.context)
    && typeof value.context.quoteKey === 'string'
    && typeof value.context.tokenInAddress === 'string'
    && typeof value.context.tokenOutAddress === 'string';
}

export function pendingOnchainSubmissionKey(
  namespace: OnchainSubmissionNamespace,
  chainId: number,
  wallet: string,
): string {
  return namespace === 'swap-aggregator' ? aggregatorSubmissionKey(chainId, wallet) : namespace === 'unified'
    ? unifiedSubmissionKey(chainId, wallet)
    : routefiSubmissionKey(chainId, wallet);
}

export function readPendingOnchainSubmissions(
  namespace: OnchainSubmissionNamespace,
  chainId: number,
  wallet: string,
  now = Date.now(),
): PendingOnchainSubmission[] {
  const store = storage();
  if (!store) return [];
  const key = pendingOnchainSubmissionKey(namespace, chainId, wallet);
  try {
    const parsed = JSON.parse(store.getItem(key) ?? '[]') as unknown;
    if (!Array.isArray(parsed)) return [];
    const valid = parsed
      .filter((entry): entry is PendingOnchainSubmission => isPendingEntry(entry, chainId, wallet))
      .filter((entry) => now - entry.createdAt <= PENDING_SUBMISSION_TTL_MS)
      .sort((left, right) => right.createdAt - left.createdAt)
      .slice(0, MAX_PENDING_SUBMISSIONS);
    if (valid.length !== parsed.length) writeLocalStorageValue(store, key, JSON.stringify(valid));
    return valid;
  } catch {
    return [];
  }
}

export function savePendingOnchainSubmission(
  namespace: OnchainSubmissionNamespace,
  entry: PendingOnchainSubmission,
): void {
  const store = storage();
  if (!store) return;
  const next = [
    entry,
    ...readPendingOnchainSubmissions(namespace, entry.chainId, entry.wallet).filter((item) => item.id !== entry.id),
  ]
    .sort((left, right) => right.createdAt - left.createdAt)
    .slice(0, MAX_PENDING_SUBMISSIONS);
  writeLocalStorageValue(store, pendingOnchainSubmissionKey(namespace, entry.chainId, entry.wallet), JSON.stringify(next));
}

export function removePendingOnchainSubmission(
  namespace: OnchainSubmissionNamespace,
  chainId: number,
  wallet: string,
  id: string,
): void {
  const store = storage();
  if (!store) return;
  const next = readPendingOnchainSubmissions(namespace, chainId, wallet).filter((entry) => entry.id !== id);
  writeLocalStorageValue(store, pendingOnchainSubmissionKey(namespace, chainId, wallet), JSON.stringify(next));
}

export function findPendingOnchainApproval(
  namespace: OnchainSubmissionNamespace,
  chainId: number,
  wallet: string,
  approveTx: TxPayload,
): Extract<PendingOnchainSubmission, { kind: 'approval' }> | undefined {
  const to = approveTx.to.toLowerCase();
  const data = approveTx.data.toLowerCase();
  return readPendingOnchainSubmissions(namespace, chainId, wallet).find(
    (entry): entry is Extract<PendingOnchainSubmission, { kind: 'approval' }> =>
      entry.kind === 'approval'
      && entry.approveTx.to.toLowerCase() === to
      && entry.approveTx.data.toLowerCase() === data,
  );
}
