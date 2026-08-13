import { getAddress, isHash } from 'viem';
import type { Address } from '../../../domains/routefi/types';
import { pendingApprovalRevocationsKey } from '../../../../../shared/storage/local-storage-evm-keys';
import { writeLocalStorageValue } from '../../../../../shared/storage/local-storage-cache-recovery';

const MAX_RECORDS = 20;
const TTL_MS = 24 * 60 * 60 * 1000;

export interface PendingApprovalRevocation {
  chainId: number;
  account: Address;
  token: Address;
  spender: Address;
  txHash: `0x${string}`;
  createdAt: number;
}

function storage(): Storage | undefined {
  return typeof localStorage === 'undefined' ? undefined : localStorage;
}

function key(chainId: number, account: Address): string {
  return pendingApprovalRevocationsKey(chainId, account);
}

function isEntry(value: unknown, chainId: number, account: Address): value is PendingApprovalRevocation {
  if (!value || typeof value !== 'object') return false;
  const entry = value as Partial<PendingApprovalRevocation>;
  try {
    return entry.chainId === chainId
      && getAddress(entry.account ?? '0x') === getAddress(account)
      && Boolean(getAddress(entry.token ?? '0x'))
      && Boolean(getAddress(entry.spender ?? '0x'))
      && typeof entry.txHash === 'string'
      && isHash(entry.txHash)
      && typeof entry.createdAt === 'number';
  } catch {
    return false;
  }
}

export function readPendingApprovalRevocations(
  chainId: number,
  account: Address,
  now = Date.now(),
): PendingApprovalRevocation[] {
  const target = storage();
  if (!target) return [];
  try {
    const parsed = JSON.parse(target.getItem(key(chainId, account)) ?? '[]') as unknown;
    if (!Array.isArray(parsed)) return [];
    const valid = parsed
      .filter((entry): entry is PendingApprovalRevocation => isEntry(entry, chainId, account))
      .filter((entry) => now - entry.createdAt <= TTL_MS)
      .slice(0, MAX_RECORDS);
    if (valid.length !== parsed.length) writeLocalStorageValue(target, key(chainId, account), JSON.stringify(valid));
    return valid;
  } catch {
    return [];
  }
}

export function savePendingApprovalRevocation(entry: PendingApprovalRevocation): void {
  const target = storage();
  if (!target) return;
  const entryKey = `${entry.token.toLowerCase()}:${entry.spender.toLowerCase()}`;
  const next = [
    entry,
    ...readPendingApprovalRevocations(entry.chainId, entry.account).filter((item) => (
      `${item.token.toLowerCase()}:${item.spender.toLowerCase()}` !== entryKey
    )),
  ].slice(0, MAX_RECORDS);
  try {
    writeLocalStorageValue(target, key(entry.chainId, entry.account), JSON.stringify(next));
  } catch {
    // Storage failure must not affect the already submitted transaction.
  }
}

export function removePendingApprovalRevocation(
  chainId: number,
  account: Address,
  token: Address,
  spender: Address,
): void {
  const target = storage();
  if (!target) return;
  const next = readPendingApprovalRevocations(chainId, account).filter((item) => (
    item.token.toLowerCase() !== token.toLowerCase()
    || item.spender.toLowerCase() !== spender.toLowerCase()
  ));
  try {
    writeLocalStorageValue(target, key(chainId, account), JSON.stringify(next));
  } catch {
    // Ignore storage failures.
  }
}
