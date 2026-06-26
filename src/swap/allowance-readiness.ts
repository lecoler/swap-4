import { decodeFunctionData, decodeFunctionResult, encodeFunctionData, type Hex } from 'viem';
import { ZERO_ADDRESS } from '../config/chains';
import { logDevEvent } from '../debug/dev-event-log';
import type { AggregateReadItem } from '../rpc/aggregate-read-plan';
import type { Address, TxPayload } from '../routefi/types';
import { MAX_UINT256_APPROVAL } from '../wallet/approval';
import { readErc20Allowance } from '../wallet/allowance';

const ERC20_ALLOWANCE_APPROVE_ABI = [
  {
    type: 'function',
    name: 'allowance',
    stateMutability: 'view',
    inputs: [
      { name: 'owner', type: 'address' },
      { name: 'spender', type: 'address' },
    ],
    outputs: [{ name: '', type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'approve',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'spender', type: 'address' },
      { name: 'amount', type: 'uint256' },
    ],
    outputs: [{ name: '', type: 'bool' }],
  },
] as const;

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

export function allowanceReadinessKey(input: AllowanceReadinessKey): string {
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
    callData: encodeFunctionData({
      abi: ERC20_ALLOWANCE_APPROVE_ABI,
      functionName: 'allowance',
      args: [normalize(input.owner), normalize(input.spender)],
    }),
    decode: (returnData: Hex) => decodeFunctionResult({
      abi: ERC20_ALLOWANCE_APPROVE_ABI,
      functionName: 'allowance',
      data: returnData,
    }) as bigint,
  };
}

export function writeApprovedAllowanceFromTx(input: {
  chainId: number;
  owner: Address;
  approveTx?: TxPayload;
}): boolean {
  if (!input.approveTx) return false;
  try {
    const decoded = decodeFunctionData({
      abi: ERC20_ALLOWANCE_APPROVE_ABI,
      data: input.approveTx.data,
    });
    if (decoded.functionName !== 'approve') return false;
    const [spender] = decoded.args;
    setCachedAllowance({
      chainId: input.chainId,
      owner: input.owner,
      token: input.approveTx.to,
      spender,
      allowance: MAX_UINT256_APPROVAL,
      status: 'ready',
    });
    return true;
  } catch {
    return false;
  }
}
