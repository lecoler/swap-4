import {
  isNativeSolanaToken,
  isSolanaPublicKey,
  normalizeSolanaMintForApi,
} from './address';
import { SOLANA_METADATA_BASE_URL, WSOL_MINT } from './config';
import { isSolanaToken2022MintLite } from './mint-program';
import type { SolanaToken } from './types';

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

export async function fetchSolanaTokenMetadata(
  mint: string,
  fetcher: typeof fetch = fetch,
  tokenProgramFetcher: typeof fetch = fetch,
): Promise<SolanaToken> {
  const normalizedMint = normalizeSolanaMintForApi(mint);
  const [response, isToken2022] = await Promise.all([
    fetcher(`${SOLANA_METADATA_BASE_URL}/api/getSolanaToken?address=${encodeURIComponent(normalizedMint)}`),
    isSolanaToken2022MintLite(normalizedMint, tokenProgramFetcher),
  ]);
  if (!response.ok) {
    throw new Error(`Failed to fetch Solana token metadata: ${response.status}`);
  }
  const token = normalizeMetadataResponse(await response.json(), normalizedMint);
  if (!token) {
    throw new Error('Invalid Solana token metadata response');
  }
  return {
    ...token,
    isToken2022,
  };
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
