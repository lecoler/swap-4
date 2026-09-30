import type { Token } from '../trading/types';
import { tokenKey } from '../tokens/token-selector-model';
import {
  readTokenBalanceInfo,
  readTokenBalancesInfoMulticall,
  type TokenBalanceInfo,
} from './balances';

export type { TokenBalanceInfo } from './balances';

export const TOKEN_BALANCE_FRESH_MS = 60_000;
export const TOKEN_BALANCE_STALE_MS = TOKEN_BALANCE_FRESH_MS + 5 * 60_000;

const TOKEN_BALANCE_ERROR_MS = 15_000;
const MAX_CACHE_ENTRIES = 10_000;

type BalanceReader = (owner: `0x${string}`, token: Token) => Promise<TokenBalanceInfo>;
type BatchBalanceReader = (owner: `0x${string}`, tokens: Token[]) => Promise<Record<string, TokenBalanceInfo>>;

export type TokenBalanceLoadState = 'fresh' | 'stale' | 'loading' | 'error' | 'missing';

export interface TokenBalanceSnapshot {
  balances: Record<string, TokenBalanceInfo>;
  states: Record<string, TokenBalanceLoadState>;
}

export interface LoadTokenBalancesOptions {
  reader?: BalanceReader;
  batchReader?: BatchBalanceReader;
  now?: number;
  concurrency?: number;
  force?: boolean;
}

interface CacheEntry {
  value: TokenBalanceInfo;
  updatedAt: number;
}

const cache = new Map<string, CacheEntry>();
const failures = new Map<string, number>();
const inFlight = new Map<string, Promise<TokenBalanceInfo | undefined>>();
const requestVersions = new Map<string, number>();
const subscribers = new Set<() => void>();

function cacheKey(owner: `0x${string}`, token: Token): string {
  return `${owner.toLowerCase()}:${tokenKey(token)}`;
}

function notifySubscribers(): void {
  for (const subscriber of subscribers) subscriber();
}

function touchCacheEntry(key: string, entry: CacheEntry): void {
  cache.delete(key);
  cache.set(key, entry);
  while (cache.size > MAX_CACHE_ENTRIES) {
    const oldestKey = cache.keys().next().value as string | undefined;
    if (!oldestKey) break;
    cache.delete(oldestKey);
    failures.delete(oldestKey);
    requestVersions.delete(oldestKey);
  }
}

function nextRequestVersion(key: string): number {
  const version = (requestVersions.get(key) ?? 0) + 1;
  requestVersions.set(key, version);
  return version;
}

function storeBalance(key: string, version: number, value: TokenBalanceInfo, updatedAt: number): void {
  if (requestVersions.get(key) !== version) return;
  touchCacheEntry(key, { value, updatedAt });
  failures.delete(key);
}

function storeFailure(key: string, version: number, failedAt: number): void {
  if (requestVersions.get(key) !== version) return;
  failures.set(key, failedAt);
}

async function loadWithConcurrency(
  owner: `0x${string}`,
  tokens: Token[],
  reader: BalanceReader,
  concurrency: number,
): Promise<Record<string, TokenBalanceInfo>> {
  const result: Record<string, TokenBalanceInfo> = {};
  let index = 0;

  const worker = async (): Promise<void> => {
    while (index < tokens.length) {
      const token = tokens[index++];
      try {
        result[tokenKey(token)] = await reader(owner, token);
      } catch {
        // 单项失败保持 unknown，不能把 RPC 故障伪装成真实 0 余额。
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(concurrency, tokens.length) }, worker));
  return result;
}

async function readPendingBalances(
  owner: `0x${string}`,
  tokens: Token[],
  reader: BalanceReader,
  batchReader: BatchBalanceReader | undefined,
  concurrency: number,
): Promise<Record<string, TokenBalanceInfo>> {
  let result: Record<string, TokenBalanceInfo> = {};

  if (batchReader) {
    try {
      result = await batchReader(owner, tokens);
    } catch {
      // Multicall 整批失败时继续使用单 token 有界并发回退。
    }
  }

  const missing = tokens.filter((token) => !result[tokenKey(token)]);
  if (!missing.length) return result;
  const fallback = await loadWithConcurrency(owner, missing, reader, concurrency);
  return { ...result, ...fallback };
}

export function subscribeTokenBalanceCache(subscriber: () => void): () => void {
  subscribers.add(subscriber);
  return () => subscribers.delete(subscriber);
}

export function setCachedTokenBalance(
  owner: `0x${string}`,
  token: Token,
  value: TokenBalanceInfo,
  updatedAt = Date.now(),
): void {
  const key = cacheKey(owner, token);
  const version = nextRequestVersion(key);
  storeBalance(key, version, value, updatedAt);
  notifySubscribers();
}

/** Reserve versions before an external aggregate read so late results cannot overwrite newer reads. */
export function beginTokenBalanceCacheUpdate(owner: `0x${string}`, tokens: readonly Token[]): (balances: Record<string, TokenBalanceInfo>) => void {
  const entries = tokens.map((token) => ({ token, key: cacheKey(owner, token), version: nextRequestVersion(cacheKey(owner, token)) }));
  return (balances) => {
    for (const { token, key, version } of entries) {
      const value = balances[tokenKey(token)];
      if (value) storeBalance(key, version, value, Date.now());
    }
    notifySubscribers();
  };
}

export function setCachedTokenBalanceFailure(
  owner: `0x${string}`,
  token: Token,
  failedAt = Date.now(),
): void {
  const key = cacheKey(owner, token);
  const version = nextRequestVersion(key);
  storeFailure(key, version, failedAt);
  notifySubscribers();
}

export function getTokenBalanceSnapshot(
  owner: `0x${string}`,
  tokens: Token[],
  now = Date.now(),
): TokenBalanceSnapshot {
  const balances: Record<string, TokenBalanceInfo> = {};
  const states: Record<string, TokenBalanceLoadState> = {};

  for (const token of tokens) {
    const key = cacheKey(owner, token);
    const publicKey = tokenKey(token);
    const cached = cache.get(key);
    const age = cached ? now - cached.updatedAt : Number.POSITIVE_INFINITY;

    if (cached && age <= TOKEN_BALANCE_STALE_MS) {
      balances[publicKey] = cached.value;
      states[publicKey] = age < TOKEN_BALANCE_FRESH_MS ? 'fresh' : 'stale';
    } else if (cached) {
      cache.delete(key);
    }

    if (inFlight.has(key) && !states[publicKey]) {
      states[publicKey] = 'loading';
    } else if (!states[publicKey]) {
      const failedAt = failures.get(key);
      if (failedAt !== undefined && now - failedAt < TOKEN_BALANCE_ERROR_MS) states[publicKey] = 'error';
      else states[publicKey] = 'missing';
    }
  }

  return { balances, states };
}

export function clearTokenBalanceCache(): void {
  cache.clear();
  failures.clear();
  inFlight.clear();
  requestVersions.clear();
  notifySubscribers();
}

export async function loadTokenBalances(
  owner: `0x${string}`,
  tokens: Token[],
  options: LoadTokenBalancesOptions = {},
): Promise<Record<string, TokenBalanceInfo>> {
  const now = options.now ?? Date.now();
  const reader = options.reader ?? readTokenBalanceInfo;
  const batchReader = options.batchReader ?? (options.reader ? undefined : readTokenBalancesInfoMulticall);
  const concurrency = Math.max(1, options.concurrency ?? 4);
  const force = options.force === true;
  const result: Record<string, TokenBalanceInfo> = {};
  const waiting: Array<{ token: Token; promise: Promise<TokenBalanceInfo | undefined> }> = [];
  const pending: Token[] = [];

  for (const token of tokens) {
    const key = cacheKey(owner, token);
    const cached = cache.get(key);
    if (force && cached) {
      touchCacheEntry(key, {
        ...cached,
        updatedAt: Math.min(cached.updatedAt, now - TOKEN_BALANCE_FRESH_MS),
      });
    }
    if (!force && cached && now - cached.updatedAt < TOKEN_BALANCE_FRESH_MS) {
      touchCacheEntry(key, cached);
      result[tokenKey(token)] = cached.value;
      continue;
    }
    const existing = !force ? inFlight.get(key) : undefined;
    if (existing) waiting.push({ token, promise: existing });
    else pending.push(token);
  }

  if (pending.length) {
    const versions = new Map(pending.map((token) => {
      const key = cacheKey(owner, token);
      return [key, nextRequestVersion(key)];
    }));
    const batchPromise = readPendingBalances(owner, pending, reader, batchReader, concurrency);

    for (const token of pending) {
      const key = cacheKey(owner, token);
      const publicKey = tokenKey(token);
      const version = versions.get(key) as number;
      const promise = batchPromise.then((values) => {
        const value = values[publicKey];
        if (value) storeBalance(key, version, value, now);
        else storeFailure(key, version, now);
        return value;
      });
      inFlight.set(key, promise);
      waiting.push({ token, promise });
      void promise.finally(() => {
        if (inFlight.get(key) === promise) inFlight.delete(key);
      });
    }
    notifySubscribers();
  }

  await Promise.all(waiting.map(async ({ token, promise }) => {
    const value = await promise;
    if (value) result[tokenKey(token)] = value;
  }));
  if (waiting.length) notifySubscribers();
  return result;
}
