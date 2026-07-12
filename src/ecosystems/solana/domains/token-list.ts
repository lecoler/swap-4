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

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function firstRecord(value: unknown): Record<string, unknown> | undefined {
  if (Array.isArray(value)) return isRecord(value[0]) ? value[0] : undefined;
  return isRecord(value) ? value : undefined;
}

function pickMetadataRecord(value: unknown): Record<string, unknown> | undefined {
  const root = firstRecord(value);
  if (!root) return undefined;

  const data = isRecord(root.data) ? root.data : root;
  if ('tokens' in data) return firstRecord(data.tokens);
  if ('token' in data) return firstRecord(data.token);
  if ('tokens' in root) return firstRecord(root.tokens);
  if ('token' in root) return firstRecord(root.token);
  return data;
}

function normalizeTokenText(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function normalizeTokenDecimals(value: unknown): number | undefined {
  const numeric = typeof value === 'string' && value.trim() ? Number(value) : value;
  return typeof numeric === 'number' && Number.isInteger(numeric) && numeric >= 0 ? numeric : undefined;
}

function normalizeMetadataResponse(value: unknown, fallbackMint: string): SolanaToken | undefined {
  const data = pickMetadataRecord(value);
  if (!data) return undefined;
  const mint = normalizeTokenText(data.address) ?? normalizeTokenText(data.mint) ?? fallbackMint;
  if (!isSolanaPublicKey(mint)) return undefined;
  const symbol = normalizeTokenText(data.symbol);
  const decimals = normalizeTokenDecimals(data.decimals);
  if (!symbol || decimals === undefined) return undefined;
  const name = normalizeTokenText(data.name) ?? symbol;
  const logoUrl = normalizeTokenText(data.logoURI) ?? normalizeTokenText(data.logoUrl);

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

export function getSolanaTokenList(
  imported: SolanaToken[] = [],
  resolvedMetadata: SolanaToken[] = [],
  listedTokens: SolanaToken[] = [],
): SolanaToken[] {
  return mergeSolanaTokens(
    mergeSolanaTokens(mergeSolanaTokens(getSolanaCommonTokens(), loadSolanaDefaultTokenList()), listedTokens),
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
