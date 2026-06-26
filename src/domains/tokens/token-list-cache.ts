import type { Token } from '../routefi/types';

const STORAGE_KEY = 'routefi.backendTokens.v1';

interface CachedTokenList {
  updatedAt: number;
  tokens: Token[];
}

type CachedTokenLists = Record<string, CachedTokenList>;

function storage(): Storage | null {
  return typeof localStorage === 'undefined' ? null : localStorage;
}

function readAll(): CachedTokenLists {
  const raw = storage()?.getItem(STORAGE_KEY);
  if (!raw) return {};
  try {
    return JSON.parse(raw) as CachedTokenLists;
  } catch {
    return {};
  }
}

function isTokenLike(token: Token): boolean {
  return Boolean(token && typeof token.address === 'string' && typeof token.symbol === 'string' && typeof token.chainId === 'number');
}

export function getCachedBackendTokens(chainId: number): Token[] | undefined {
  const cached = readAll()[String(chainId)];
  if (!cached?.tokens?.length) return undefined;
  const tokens = cached.tokens.filter((token) => token.chainId === chainId && isTokenLike(token));
  return tokens.length ? tokens : undefined;
}

export function setCachedBackendTokens(chainId: number, tokens: Token[]): void {
  const nextTokens = tokens.filter((token) => token.chainId === chainId && isTokenLike(token));
  if (!nextTokens.length) return;
  const all = readAll();
  all[String(chainId)] = {
    updatedAt: Date.now(),
    tokens: nextTokens,
  };
  storage()?.setItem(STORAGE_KEY, JSON.stringify(all));
}
