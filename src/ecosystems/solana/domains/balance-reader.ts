import type { Connection } from '@solana/web3.js';
import { logDevEvent } from '../../../shared/debug/dev-event-log';
import { getSolanaTokenIdentityKey } from './address';
import { SOL_NATIVE_TOKEN_ID } from './config';
import type { SolanaToken } from './types';
import type { SolanaTokenBalanceInfo } from './token-selection';
import * as runtime from './balances';
const tokenKey = (token: SolanaToken) => getSolanaTokenIdentityKey(token.mint);
const SOLANA_BALANCE_READ_DEDUPE_MS = 1_500;
const solanaBalanceCache = new Map<string, SolanaBalanceCacheEntry>();
const solanaConnectionIds = new WeakMap<object, number>();
let nextSolanaConnectionId = 1;

function solanaConnectionCacheKey(connection: Connection): string {
  const objectConnection = connection as object;
  let id = solanaConnectionIds.get(objectConnection);
  if (!id) {
    id = nextSolanaConnectionId;
    nextSolanaConnectionId += 1;
    solanaConnectionIds.set(objectConnection, id);
  }
  return `connection:${id}`;
}

function solanaBalanceReadCacheKey(
  connection: Connection,
  walletAddress: string,
  tokensBalanceKey: string,
): string {
  return [
    solanaConnectionCacheKey(connection),
    walletAddress,
    tokensBalanceKey,
  ].join('|');
}

export function readSolanaBalancesDeduped(
  connection: Connection,
  walletAddress: string,
  balanceTokens: SolanaToken[],
  tokensBalanceKey: string,
  options: SolanaBalanceReadOptions = {},
): SolanaBalanceCacheEntry {
  const cacheKey = solanaBalanceReadCacheKey(connection, walletAddress, tokensBalanceKey);
  const now = Date.now();
  const cached = solanaBalanceCache.get(cacheKey);
  if (!options.force && cached && cached.expiresAt > now) {
    if (__DEV_EVENT_LOG__) {
      logDevEvent('balance', 'solana:read:deduped', {
        walletAddress,
        tokens: balanceTokens.length,
        tokensBalanceKey,
      });
    }
    return cached;
  }

  if (__DEV_EVENT_LOG__) {
    logDevEvent('balance', options.force ? 'solana:read:force-start' : 'solana:read:start', {
      endpoint: solanaConnectionCacheKey(connection),
      walletAddress,
      tokens: balanceTokens.length,
      tokensBalanceKey,
    });
  }

  const native = runtime.readSolanaNativeBalance(connection, walletAddress)
    .then(runtime.buildSolanaNativeBalanceMap);
  const tokenBalances = runtime.readSolanaTokenBalances(connection, walletAddress, balanceTokens);
  const promise = Promise.allSettled([native, tokenBalances]).then(([nativeResult, tokenBalancesResult]) => {
    const nextBalances = tokenBalancesResult.status === 'fulfilled' ? tokenBalancesResult.value : {};
    const balances = nativeResult.status !== 'fulfilled' ? nextBalances : {
      ...nextBalances,
      ...nativeResult.value,
    };
    if (__DEV_EVENT_LOG__) {
      logDevEvent('balance', 'solana:read:end', {
        walletAddress,
        balances: Object.keys(balances).length,
        nativeStatus: nativeResult.status,
        tokenStatus: tokenBalancesResult.status,
      });
    }
    return balances;
  });

  const entry = { expiresAt: Infinity, native, tokens: tokenBalances, promise };
  solanaBalanceCache.set(cacheKey, entry);
  void promise.then((balances) => {
    const active = solanaBalanceCache.get(cacheKey);
    if (active?.promise === promise) {
      if (solanaBalancesComplete(balances, balanceTokens)) {
        active.expiresAt = Date.now() + SOLANA_BALANCE_READ_DEDUPE_MS;
      } else {
        solanaBalanceCache.delete(cacheKey);
      }
    }
  });
  return entry;
}

export function solanaBalancesComplete(balances: SolanaBalanceMap, tokens: SolanaToken[]): boolean {
  return Boolean(balances[SOL_NATIVE_TOKEN_ID]) && tokens.every((token) => Boolean(balances[tokenKey(token)]));
}

type SolanaBalanceMap = Record<string, SolanaTokenBalanceInfo>;

interface SolanaBalanceCacheEntry {
  expiresAt: number;
  native: Promise<SolanaBalanceMap>;
  tokens: Promise<SolanaBalanceMap>;
  promise: Promise<SolanaBalanceMap>;
}

interface SolanaBalanceReadOptions {
  force?: boolean;
}
