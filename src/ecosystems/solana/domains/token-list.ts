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
    isToken2022: false,
  },
  {
    id: WSOL_MINT,
    mint: WSOL_MINT,
    symbol: 'WSOL',
    name: 'Wrapped SOL',
    isToken2022: false,
    decimals: 9,
    logoUrl: '/assets/shared/sol.webp',
  },
  {
    id: USDT_MINT,
    mint: USDT_MINT,
    symbol: 'USDT',
    name: 'Tether USD',
    isToken2022: false,
    decimals: 6,
    logoUrl: '/assets/shared/usdt.png',
  },
  {
    id: USDC_MINT,
    mint: USDC_MINT,
    symbol: 'USDC',
    name: 'USD Coin',
    isToken2022: false,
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
  const key = getSolanaTokenIdentityKey(mint);
  return SOLANA_COMMON_TOKENS.some((token) => tokenKey(token) === key);
}

export function mergeSolanaTokens(base: SolanaToken[], imported: SolanaToken[], confirmedPrograms = false): SolanaToken[] {
  const map = new Map<string, SolanaToken>();
  for (const token of base) map.set(tokenKey(token), token);
  for (const token of imported) {
    const key = tokenKey(token);
    const existing = map.get(key);
    if (!existing) map.set(key, { ...token, imported: true });
    else if (token.isToken2022 !== undefined && (existing.isToken2022 === undefined
      || (confirmedPrograms && !isSolanaCommonToken(token.mint)))) {
      // Preserve display/list priority while sharing confirmed mint ownership.
      map.set(key, { ...existing, isToken2022: token.isToken2022 });
    }
  }
  return [...map.values()];
}

export function getSolanaTokenList(
  imported: SolanaToken[] = [],
  resolvedMetadata: SolanaToken[] = [],
  listedTokens: SolanaToken[] = [],
): SolanaToken[] {
  return mergeSolanaTokens(
    mergeSolanaTokens(mergeSolanaTokens(getSolanaCommonTokens(), listedTokens), imported),
    resolvedMetadata,
    true,
  );
}
