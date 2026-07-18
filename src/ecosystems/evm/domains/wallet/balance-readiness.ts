import { ZERO_ADDRESS } from '../../config/chains';
import type { Address } from '../routefi/types';

export interface BalanceReadinessKey {
  chainId: number;
  owner: Address;
  token: Address;
}

export interface BalanceCacheEntry extends BalanceReadinessKey {
  balance: bigint;
  status: 'ready' | 'failed' | 'stale';
  updatedAt: number;
}

const NATIVE_BALANCE_SNAPSHOT_MS = 3_000;
const cache = new Map<string, BalanceCacheEntry>();
const inFlight = new Map<string, Promise<bigint>>();

function normalize(address: string): Address {
  return address.toLowerCase() as Address;
}

function key(input: BalanceReadinessKey): string {
  return [input.chainId, normalize(input.owner), normalize(input.token)].join(':');
}

function isNative(token: Address): boolean {
  return normalize(token) === ZERO_ADDRESS;
}

export function getCachedBalance(input: BalanceReadinessKey): BalanceCacheEntry | undefined {
  return cache.get(key(input));
}

export function setCachedBalance(input: BalanceReadinessKey & { balance: bigint; updatedAt?: number }): void {
  cache.set(key(input), {
    chainId: input.chainId,
    owner: normalize(input.owner),
    token: normalize(input.token),
    balance: input.balance,
    status: 'ready',
    updatedAt: input.updatedAt ?? Date.now(),
  });
}

export function markBalanceStale(input: BalanceReadinessKey): void {
  const existing = getCachedBalance(input);
  if (existing) cache.set(key(input), { ...existing, status: 'stale' });
}

export async function ensureBalanceReady(input: BalanceReadinessKey & {
  read: () => Promise<bigint>;
  now?: number;
}): Promise<bigint> {
  const cacheKey = key(input);
  const existing = cache.get(cacheKey);
  const now = input.now ?? Date.now();
  const fresh = existing?.status === 'ready'
    && (!isNative(input.token) || now - existing.updatedAt <= NATIVE_BALANCE_SNAPSHOT_MS);
  if (fresh && existing) return existing.balance;
  const pending = inFlight.get(cacheKey);
  if (pending) return pending;
  const request = input.read()
    .then((balance) => {
      setCachedBalance({ ...input, balance, updatedAt: now });
      return balance;
    })
    .catch((error) => {
      cache.set(cacheKey, {
        chainId: input.chainId,
        owner: normalize(input.owner),
        token: normalize(input.token),
        balance: 0n,
        status: 'failed',
        updatedAt: now,
      });
      throw error;
    })
    .finally(() => inFlight.delete(cacheKey));
  inFlight.set(cacheKey, request);
  return request;
}

export function clearBalanceReadinessCache(): void {
  cache.clear();
  inFlight.clear();
}
