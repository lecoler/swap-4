import { getSolanaTokenIdentityKey } from './address';
import { SOL_NATIVE_TOKEN_ID, SOLANA_CHAIN_ID, USDT_MINT } from './config';
import type { SolanaToken } from './types';

export interface SolanaTokenBalanceInfo {
  raw: bigint;
  formatted: string;
}

export interface SolanaTokenPairSelection {
  payToken?: SolanaToken;
  receiveToken?: SolanaToken;
}

export type SolanaTokenPairSide = 'pay' | 'receive';

interface StoredSolanaTokenSelection {
  payMint: string;
  receiveMint: string;
}

const selectionKey = (account?: string) => 'w.solana.swapTokens.v1:'
  + SOLANA_CHAIN_ID
  + (account ? `:${account}` : '');

function key(value: string): string {
  return getSolanaTokenIdentityKey(value);
}

function tokenKey(token: SolanaToken): string {
  return key(token.mint);
}

function resolveStorage(storage?: Storage): Storage | undefined {
  return storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
}

function parseStoredSelection(value: string | null): StoredSolanaTokenSelection | undefined {
  if (!value) return undefined;
  try {
    const parsed = JSON.parse(value) as Partial<StoredSolanaTokenSelection>;
    if (typeof parsed.payMint === 'string' && typeof parsed.receiveMint === 'string') {
      return { payMint: key(parsed.payMint), receiveMint: key(parsed.receiveMint) };
    }
  } catch {
    // 本地缓存损坏时回退默认 SOL/USDT，避免阻塞 Solana 首屏。
  }
  return undefined;
}

export function applySolanaTokenPairSelection(
  current: SolanaTokenPairSelection,
  side: SolanaTokenPairSide,
  selectedToken: SolanaToken,
): SolanaTokenPairSelection {
  if (side === 'pay') {
    return current.receiveToken && tokenKey(selectedToken) === tokenKey(current.receiveToken)
      ? { payToken: selectedToken, receiveToken: current.payToken }
      : { payToken: selectedToken, receiveToken: current.receiveToken };
  }
  return current.payToken && tokenKey(selectedToken) === tokenKey(current.payToken)
    ? { payToken: current.receiveToken, receiveToken: selectedToken }
    : { payToken: current.payToken, receiveToken: selectedToken };
}

export function restoreSolanaTokenPair(tokens: SolanaToken[], storedPayMint = SOL_NATIVE_TOKEN_ID, storedReceiveMint = USDT_MINT): SolanaTokenPairSelection {
  const payToken = tokens.find((token) => tokenKey(token) === key(storedPayMint));
  const receiveToken = tokens.find((token) => tokenKey(token) === key(storedReceiveMint));
  return { payToken, receiveToken };
}

export function storeSolanaTokenSelection(
  payToken: SolanaToken,
  receiveToken: SolanaToken,
  storage?: Storage,
  account?: string,
): void {
  try {
    resolveStorage(storage)?.setItem(
      selectionKey(account),
      JSON.stringify({ payMint: key(payToken.mint), receiveMint: key(receiveToken.mint) }),
    );
  } catch {
    // Selection is disposable and falls back to the current in-memory pair.
  }
}

export function resolveStoredSolanaTokenSelection(
  tokens: SolanaToken[],
  storage?: Storage,
  account?: string,
): SolanaTokenPairSelection {
  const targetStorage = resolveStorage(storage);
  const stored = parseStoredSelection(
    (account ? targetStorage?.getItem(selectionKey(account)) : null) ??
    targetStorage?.getItem(selectionKey()) ??
    null,
  );
  const fallback = restoreSolanaTokenPair(tokens);
  if (!stored) return fallback;

  const payToken = tokens.find((token) => tokenKey(token) === stored.payMint) ?? fallback.payToken;
  const payKey = payToken ? tokenKey(payToken) : '';
  const receiveToken =
    tokens.find((token) => tokenKey(token) === stored.receiveMint && tokenKey(token) !== payKey) ??
    (fallback.receiveToken && tokenKey(fallback.receiveToken) !== payKey ? fallback.receiveToken : undefined) ??
    tokens.find((token) => tokenKey(token) !== payKey);

  return { payToken, receiveToken };
}
