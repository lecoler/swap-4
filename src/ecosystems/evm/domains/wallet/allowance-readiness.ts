import { decodeFunctionData, erc20Abi } from 'viem';
import { ZERO_ADDRESS } from '../../config/chains';
import { logDevEvent } from '../../../../shared/debug/dev-event-log';
import type { AggregateReadItem } from '../rpc/aggregate-read-plan';
import type { Address, TxPayload } from '../routefi/types';
import { MAX_UINT256_APPROVAL } from './approval';
import { decodeErc20AllowanceResult, encodeErc20AllowanceCall, readErc20Allowance } from './allowance';

export type AllowanceCacheStatus = 'ready' | 'failed' | 'stale';

export interface AllowanceReadinessKey {
  chainId: number;
  token: Address;
  owner: Address;
  spender: Address;
}

export interface AllowanceCacheEntry extends AllowanceReadinessKey {
  allowance: bigint;
  status: AllowanceCacheStatus;
  updatedAt: number;
}

type AllowanceReader = (input: AllowanceReadinessKey) => Promise<bigint>;

const cache = new Map<string, AllowanceCacheEntry>();
const inFlight = new Map<string, Promise<bigint>>();

function now(): number {
  return Date.now();
}

function normalize(address: string): Address {
  return address.toLowerCase() as Address;
}

function allowanceReadinessKey(input: AllowanceReadinessKey): string {
  return [
    input.chainId,
    normalize(input.owner),
    normalize(input.token),
    normalize(input.spender),
  ].join(':');
}

export function clearAllowanceReadinessCache(): void {
  cache.clear();
  inFlight.clear();
}

export function getCachedAllowance(input: AllowanceReadinessKey): AllowanceCacheEntry | undefined {
  return cache.get(allowanceReadinessKey(input));
}

export type AllowanceReadinessSnapshot =
  | { status: 'ready'; allowance: bigint }
  | { status: 'missing' | 'failed' | 'stale' };

export function getAllowanceReadinessSnapshot(input: AllowanceReadinessKey): AllowanceReadinessSnapshot {
  const entry = getCachedAllowance(input);
  if (!entry) return { status: 'missing' };
  if (entry.status !== 'ready') return { status: entry.status };
  return { status: 'ready', allowance: entry.allowance };
}

export function setCachedAllowance(input: AllowanceReadinessKey & {
  allowance: bigint;
  status?: AllowanceCacheStatus;
  updatedAt?: number;
}): void {
  cache.set(allowanceReadinessKey(input), {
    chainId: input.chainId,
    token: normalize(input.token),
    owner: normalize(input.owner),
    spender: normalize(input.spender),
    allowance: input.allowance,
    status: input.status ?? 'ready',
    updatedAt: input.updatedAt ?? now(),
  });
}

export function markAllowanceStale(input: AllowanceReadinessKey): void {
  const existing = getCachedAllowance(input);
  if (!existing) return;
  cache.set(allowanceReadinessKey(input), { ...existing, status: 'stale' });
}

export async function refreshAllowanceReady(input: AllowanceReadinessKey & {
  read?: AllowanceReader;
}): Promise<bigint> {
  markAllowanceStale(input);
  return ensureAllowanceReady(input);
}

function usable(entry: AllowanceCacheEntry | undefined): entry is AllowanceCacheEntry {
  return Boolean(entry && entry.status === 'ready');
}

async function defaultReadAllowance(input: AllowanceReadinessKey): Promise<bigint> {
  return readErc20Allowance({
    chainId: input.chainId,
    token: normalize(input.token),
    owner: normalize(input.owner),
    spender: normalize(input.spender),
  });
}

export async function ensureAllowanceReady(input: AllowanceReadinessKey & {
  read?: AllowanceReader;
}): Promise<bigint> {
  if (normalize(input.token) === ZERO_ADDRESS) return 0n;
  const key = allowanceReadinessKey(input);
  const existing = cache.get(key);
  const readReason = existing?.status ?? 'missing';
  if (usable(existing)) {
    if (__DEV_EVENT_LOG__) {
      logDevEvent('allowance', 'cache:hit', () => ({ key, allowance: existing.allowance.toString() }));
    }
    return existing.allowance;
  }
  const pending = inFlight.get(key);
  if (pending) return pending;

  const read = input.read ?? defaultReadAllowance;
  const request = read(input)
    .then((allowance) => {
      setCachedAllowance({ ...input, allowance, status: 'ready' });
      if (__DEV_EVENT_LOG__) {
        logDevEvent('allowance', 'read:end', () => ({ key, allowance: allowance.toString() }));
      }
      return allowance;
    })
    .catch((error) => {
      setCachedAllowance({ ...input, allowance: 0n, status: 'failed' });
      if (__DEV_EVENT_LOG__) {
        logDevEvent('allowance', 'read:error', () => ({
          key,
          error: error instanceof Error ? error.message : String(error),
        }));
      }
      throw error;
    })
    .finally(() => {
      inFlight.delete(key);
    });
  inFlight.set(key, request);
  if (__DEV_EVENT_LOG__) {
    logDevEvent('allowance', 'read:start', () => ({ key, reason: readReason }));
  }
  return request;
}

export function buildAllowanceReadItem(input: {
  chainId: number;
  token?: Address;
  owner?: Address;
  spender?: Address;
  id?: string;
  allowFailure?: boolean;
}): AggregateReadItem<bigint> | undefined {
  if (!input.token || !input.owner || !input.spender) return undefined;
  if (normalize(input.token) === ZERO_ADDRESS) return undefined;
  return {
    id: input.id ?? `allowance.${input.token.toLowerCase()}.${input.spender.toLowerCase()}`,
    target: normalize(input.token),
    allowFailure: input.allowFailure ?? true,
    callData: encodeErc20AllowanceCall(normalize(input.owner), normalize(input.spender)),
    decode: decodeErc20AllowanceResult,
  };
}

function approvedAllowanceKeyFromTx(input: {
  chainId: number;
  owner: Address;
  approveTx?: TxPayload;
}): AllowanceReadinessKey | undefined {
  if (!input.approveTx) return undefined;
  try {
    const decoded = decodeFunctionData({
      abi: erc20Abi,
      data: input.approveTx.data,
    });
    if (decoded.functionName !== 'approve') return undefined;
    const [spender] = decoded.args;
    return {
      chainId: input.chainId,
      owner: input.owner,
      token: input.approveTx.to,
      spender,
    };
  } catch {
    return undefined;
  }
}

export function writeApprovedAllowanceFromTx(input: {
  chainId: number;
  owner: Address;
  approveTx?: TxPayload;
}): boolean {
  const key = approvedAllowanceKeyFromTx(input);
  if (!key) return false;
  setCachedAllowance({ ...key, allowance: MAX_UINT256_APPROVAL, status: 'ready' });
  return true;
}

export async function refreshApprovedAllowanceFromTx(input: {
  chainId: number;
  owner: Address;
  approveTx?: TxPayload;
  read?: AllowanceReader;
}): Promise<boolean> {
  const key = approvedAllowanceKeyFromTx(input);
  if (!key) return false;
  setCachedAllowance({ ...key, allowance: MAX_UINT256_APPROVAL, status: 'ready' });
  try {
    await refreshAllowanceReady({ ...key, read: input.read });
  } catch {
    // approve receipt 已成功时保留乐观最大额度；RPC 短暂失败不应引导用户重复授权。
    setCachedAllowance({ ...key, allowance: MAX_UINT256_APPROVAL, status: 'ready' });
  }
  return true;
}
