import { normalizeSolanaMintForApi } from './address';
import { SOL_NATIVE_TOKEN_ID, USDT_MINT } from './config';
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

function key(value: string): string {
  return normalizeSolanaMintForApi(value);
}

function tokenKey(token: SolanaToken): string {
  return key(token.mint);
}

function matchesQuery(token: SolanaToken, query: string): boolean {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return true;
  return token.symbol.toLowerCase().includes(normalized) ||
    token.name.toLowerCase().includes(normalized) ||
    token.mint.toLowerCase().includes(normalized) ||
    token.id.toLowerCase().includes(normalized);
}

export function sortSolanaTokenSelectorRows(
  tokens: SolanaToken[],
  selectedToken: SolanaToken | undefined,
  balances: Record<string, SolanaTokenBalanceInfo> = {},
  query = '',
): SolanaToken[] {
  const selectedKey = selectedToken ? tokenKey(selectedToken) : undefined;
  const filtered = tokens.filter((token) => matchesQuery(token, query));
  const indexed = filtered.map((token, index) => ({ token, index, balance: balances[tokenKey(token)]?.raw ?? 0n }));
  const withBalance = indexed
    .filter((item) => item.balance > 0n)
    .sort((left, right) => {
      if (left.balance === right.balance) return left.index - right.index;
      return left.balance > right.balance ? -1 : 1;
    });
  const balancedKeys = new Set(withBalance.map((item) => tokenKey(item.token)));
  const imported = indexed
    .filter((item) => item.token.imported && !balancedKeys.has(tokenKey(item.token)))
    .sort((left, right) => (right.token.importedAt ?? right.index) - (left.token.importedAt ?? left.index));
  const importedKeys = new Set(imported.map((item) => tokenKey(item.token)));
  const backend = indexed.filter((item) => !balancedKeys.has(tokenKey(item.token)) && !importedKeys.has(tokenKey(item.token)));
  const sorted = [...withBalance, ...imported, ...backend].map((item) => item.token);

  if (!selectedKey) return sorted;
  const selected = sorted.find((token) => tokenKey(token) === selectedKey);
  if (!selected) return sorted;
  return [selected, ...sorted.filter((token) => tokenKey(token) !== selectedKey)];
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

export function resolveSolanaTokenSelection(
  query: string,
  state: { tokens: SolanaToken[]; selectedToken?: SolanaToken; balances?: Record<string, SolanaTokenBalanceInfo> },
): SolanaToken[] {
  return sortSolanaTokenSelectorRows(state.tokens, state.selectedToken, state.balances ?? {}, query);
}

export function restoreSolanaTokenPair(tokens: SolanaToken[], storedPayMint = SOL_NATIVE_TOKEN_ID, storedReceiveMint = USDT_MINT): SolanaTokenPairSelection {
  const payToken = tokens.find((token) => tokenKey(token) === key(storedPayMint));
  const receiveToken = tokens.find((token) => tokenKey(token) === key(storedReceiveMint));
  return { payToken, receiveToken };
}
