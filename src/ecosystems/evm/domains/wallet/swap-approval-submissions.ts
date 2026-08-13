import type { Address, TxPayload } from '../routefi/types';
import type { SwapApprovalMode } from './swap-approval-mode';
import { swapApprovalSubmissionKey } from '../../../../shared/storage/local-storage-evm-keys';
import { writeLocalStorageValue } from '../../../../shared/storage/local-storage-cache-recovery';

const TTL_MS = 24 * 60 * 60 * 1000;
const MAX_PENDING = 20;

export interface PendingSwapApprovalSubmission {
  schemaVersion: 1;
  stepKind: 'reset' | 'approve';
  chainId: number;
  account: Address;
  token: Address;
  spender: Address;
  tokenSymbol?: string;
  approvalMode: SwapApprovalMode;
  requiredAmount: string;
  targetAmount: string;
  txHash: `0x${string}`;
  tx: TxPayload;
  allowanceContextKey: string;
  approvalDecisionKey: string;
  tradeContextKey: string;
  createdAt: number;
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>
  & Partial<Pick<Storage, 'key' | 'length' | 'removeItem'>>;

function storageKey(chainId: number, account: Address): string {
  return swapApprovalSubmissionKey(chainId, account);
}

function resolveStorage(storage?: StorageLike): StorageLike | undefined {
  if (storage) return storage;
  return typeof localStorage === 'undefined' ? undefined : localStorage;
}

function persist(store: StorageLike, key: string, value: string): void {
  if (typeof store.key === 'function'
    && typeof store.length === 'number'
    && typeof store.removeItem === 'function') {
    writeLocalStorageValue(store as Storage, key, value);
    return;
  }
  try {
    store.setItem(key, value);
  } catch {
    // Storage failure must not affect an already submitted wallet transaction.
  }
}

function isAddress(value: unknown): value is Address {
  return typeof value === 'string' && /^0x[0-9a-fA-F]{40}$/.test(value);
}

function isHash(value: unknown): value is `0x${string}` {
  return typeof value === 'string' && /^0x[0-9a-fA-F]{64}$/.test(value);
}

function isTxPayload(value: unknown): value is TxPayload {
  if (!value || typeof value !== 'object') return false;
  const tx = value as Partial<TxPayload>;
  return isAddress(tx.to) && typeof tx.data === 'string' && /^0x[0-9a-fA-F]*$/.test(tx.data);
}

function isEntry(
  value: unknown,
  chainId: number,
  account: Address,
): value is PendingSwapApprovalSubmission {
  if (!value || typeof value !== 'object') return false;
  const entry = value as Partial<PendingSwapApprovalSubmission>;
  return entry.schemaVersion === 1
    && (entry.stepKind === 'reset' || entry.stepKind === 'approve')
    && entry.chainId === chainId
    && isAddress(entry.account)
    && entry.account.toLowerCase() === account.toLowerCase()
    && isAddress(entry.token)
    && isAddress(entry.spender)
    && (entry.approvalMode === 'exact' || entry.approvalMode === 'unlimited')
    && typeof entry.requiredAmount === 'string'
    && /^\d+$/.test(entry.requiredAmount)
    && typeof entry.targetAmount === 'string'
    && /^\d+$/.test(entry.targetAmount)
    && isHash(entry.txHash)
    && isTxPayload(entry.tx)
    && typeof entry.allowanceContextKey === 'string'
    && typeof entry.approvalDecisionKey === 'string'
    && typeof entry.tradeContextKey === 'string'
    && typeof entry.createdAt === 'number'
    && Number.isFinite(entry.createdAt);
}

export function readPendingSwapApprovalSubmissions(
  chainId: number,
  account: Address,
  storage?: StorageLike,
  now = Date.now(),
): PendingSwapApprovalSubmission[] {
  const store = resolveStorage(storage);
  if (!store) return [];
  try {
    const parsed = JSON.parse(store.getItem(storageKey(chainId, account)) ?? '[]') as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((entry): entry is PendingSwapApprovalSubmission => isEntry(entry, chainId, account))
      .filter((entry) => now - entry.createdAt <= TTL_MS)
      .sort((left, right) => right.createdAt - left.createdAt)
      .slice(0, MAX_PENDING);
  } catch {
    return [];
  }
}

export function savePendingSwapApprovalSubmission(
  entry: PendingSwapApprovalSubmission,
  storage?: StorageLike,
): void {
  const store = resolveStorage(storage);
  if (!store) return;
  const next = [
    entry,
    ...readPendingSwapApprovalSubmissions(entry.chainId, entry.account, store)
      .filter((item) => item.txHash.toLowerCase() !== entry.txHash.toLowerCase()),
  ]
    .sort((left, right) => right.createdAt - left.createdAt)
    .slice(0, MAX_PENDING);
  persist(store, storageKey(entry.chainId, entry.account), JSON.stringify(next));
}

export function removePendingSwapApprovalSubmission(
  chainId: number,
  account: Address,
  txHash: `0x${string}`,
  storage?: StorageLike,
): void {
  const store = resolveStorage(storage);
  if (!store) return;
  const next = readPendingSwapApprovalSubmissions(chainId, account, store)
    .filter((entry) => entry.txHash.toLowerCase() !== txHash.toLowerCase());
  persist(store, storageKey(chainId, account), JSON.stringify(next));
}

export function findPendingSwapApprovalStep(
  chainId: number,
  account: Address,
  allowanceContextKey: string,
  stepKind: 'reset' | 'approve',
  storage?: StorageLike,
): PendingSwapApprovalSubmission | undefined {
  return readPendingSwapApprovalSubmissions(chainId, account, storage).find((entry) =>
    entry.allowanceContextKey === allowanceContextKey && entry.stepKind === stepKind);
}
