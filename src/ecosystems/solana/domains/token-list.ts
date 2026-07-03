import { getSolanaTokenIdentityKey, isNativeSolanaToken, isSolanaPublicKey, normalizeSolanaMintForApi } from './address';
import { SOL_NATIVE_TOKEN_ID, SOLANA_METADATA_BASE_URL, USDC_MINT, USDT_MINT, WSOL_MINT } from './config';
import type { SolanaToken } from './types';

const SOLANA_COMMON_TOKENS: SolanaToken[] = [
  {
    id: SOL_NATIVE_TOKEN_ID,
    mint: SOL_NATIVE_TOKEN_ID,
    symbol: 'SOL',
    name: 'Solana',
    decimals: 9,
    logoUrl: '/assets/tokens/solana/sol.png',
    isNative: true,
  },
  {
    id: WSOL_MINT,
    mint: WSOL_MINT,
    symbol: 'WSOL',
    name: 'Wrapped SOL',
    decimals: 9,
    logoUrl: '/assets/tokens/solana/wsol.png',
  },
  {
    id: USDT_MINT,
    mint: USDT_MINT,
    symbol: 'USDT',
    name: 'Tether USD',
    decimals: 6,
    logoUrl: '/assets/tokens/solana/usdt.png',
  },
  {
    id: USDC_MINT,
    mint: USDC_MINT,
    symbol: 'USDC',
    name: 'USD Coin',
    decimals: 6,
    logoUrl: '/assets/tokens/solana/usdc.png',
  },
];

function tokenKey(token: Pick<SolanaToken, 'mint'>): string {
  return getSolanaTokenIdentityKey(token.mint);
}

function normalizeMetadataResponse(value: unknown, fallbackMint: string): SolanaToken | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const record = value as Record<string, unknown>;
  const data = (record.data && typeof record.data === 'object' ? record.data : record) as Record<string, unknown>;
  const mint = typeof data.address === 'string'
    ? data.address
    : typeof data.mint === 'string'
      ? data.mint
      : fallbackMint;
  if (!isSolanaPublicKey(mint)) return undefined;
  const symbol = typeof data.symbol === 'string' && data.symbol ? data.symbol : mint.slice(0, 4);
  const name = typeof data.name === 'string' && data.name ? data.name : symbol;
  const decimals = typeof data.decimals === 'number' && Number.isInteger(data.decimals) ? data.decimals : 0;
  const logoUrl = typeof data.logoURI === 'string'
    ? data.logoURI
    : typeof data.logoUrl === 'string'
      ? data.logoUrl
      : undefined;

  return {
    id: mint,
    mint,
    symbol,
    name,
    decimals,
    logoUrl,
  };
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

export async function fetchSolanaTokenMetadata(
  mint: string,
  fetcher: typeof fetch = fetch,
): Promise<SolanaToken> {
  const normalizedMint = normalizeSolanaMintForApi(mint);
  const response = await fetcher(`${SOLANA_METADATA_BASE_URL}/api/getSolanaToken?address=${encodeURIComponent(normalizedMint)}`);
  if (!response.ok) {
    throw new Error(`Failed to fetch Solana token metadata: ${response.status}`);
  }
  const token = normalizeMetadataResponse(await response.json(), normalizedMint);
  if (!token) {
    throw new Error('Invalid Solana token metadata response');
  }
  return token;
}

export function mergeSolanaTokens(base: SolanaToken[], imported: SolanaToken[]): SolanaToken[] {
  const map = new Map<string, SolanaToken>();
  for (const token of base) map.set(tokenKey(token), token);
  for (const token of imported) {
    if (!map.has(tokenKey(token))) map.set(tokenKey(token), { ...token, imported: true });
  }
  return [...map.values()];
}

export function loadSolanaDefaultTokenList(): SolanaToken[] {
  // TODO: Wire a trusted Solana default token list source. v1 keeps this source explicit and empty.
  return [];
}

export function getSolanaTokenList(imported: SolanaToken[] = [], resolvedMetadata: SolanaToken[] = []): SolanaToken[] {
  return mergeSolanaTokens(
    mergeSolanaTokens(getSolanaCommonTokens(), loadSolanaDefaultTokenList()),
    [...imported, ...resolvedMetadata],
  );
}

export function validateSolanaTokenImport(mint: string): string {
  if (isNativeSolanaToken(mint)) {
    throw new Error('Native SOL cannot be imported as an SPL token');
  }
  if (mint === WSOL_MINT) return mint;
  if (!isSolanaPublicKey(mint)) {
    throw new Error('Invalid Solana mint address');
  }
  return mint;
}
