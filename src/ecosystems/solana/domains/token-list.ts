import { getSolanaTokenIdentityKey } from './address';
import { SOL_NATIVE_TOKEN_ID, USDC_MINT, USDT_MINT, WSOL_MINT } from './config';
import type { SolanaToken } from './types';

const SOLANA_COMMON_TOKENS: SolanaToken[] = [
  {
    id: SOL_NATIVE_TOKEN_ID,
    mint: SOL_NATIVE_TOKEN_ID,
    symbol: 'SOL',
    name: 'Solana',
    decimals: 9,
    logoUrl: '/assets/shared/sol.webp',
    isNative: true,
  },
  {
    id: WSOL_MINT,
    mint: WSOL_MINT,
    symbol: 'WSOL',
    name: 'Wrapped SOL',
    decimals: 9,
    logoUrl: '/assets/shared/sol.webp',
  },
  {
    id: USDT_MINT,
    mint: USDT_MINT,
    symbol: 'USDT',
    name: 'Tether USD',
    decimals: 6,
    logoUrl: '/assets/shared/usdt.png',
  },
  {
    id: USDC_MINT,
    mint: USDC_MINT,
    symbol: 'USDC',
    name: 'USD Coin',
    decimals: 6,
    logoUrl: '/assets/shared/usdc.webp',
  },
];

function tokenKey(token: Pick<SolanaToken, 'mint'>): string {
  return getSolanaTokenIdentityKey(token.mint);
}

export function getSolanaCommonTokens(): SolanaToken[] {
  return SOLANA_COMMON_TOKENS.map((token) => ({ ...token }));
}

export function findSolanaCommonToken(mint: string): SolanaToken | undefined {
  const key = getSolanaTokenIdentityKey(mint);
  return getSolanaCommonTokens().find((token) => tokenKey(token) === key);
}

export function isSolanaCommonToken(mint: string | undefined): boolean {
  if (!mint) return false;
  return Boolean(findSolanaCommonToken(mint));
}

export function mergeSolanaTokens(base: SolanaToken[], imported: SolanaToken[]): SolanaToken[] {
  const map = new Map<string, SolanaToken>();
  for (const token of base) map.set(tokenKey(token), token);
  for (const token of imported) {
    if (!map.has(tokenKey(token))) map.set(tokenKey(token), { ...token, imported: true });
  }
  return [...map.values()];
}

export function getSolanaTokenList(
  imported: SolanaToken[] = [],
  resolvedMetadata: SolanaToken[] = [],
  listedTokens: SolanaToken[] = [],
): SolanaToken[] {
  return mergeSolanaTokens(
    mergeSolanaTokens(getSolanaCommonTokens(), listedTokens),
    [...imported, ...resolvedMetadata],
  );
}
