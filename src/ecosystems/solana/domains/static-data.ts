import {
  getDefaultStaticDataClient,
  getStaticDataBaseUrl,
  resolveStaticDataUrl,
  type TokenListPayload,
} from '../../../shared/static-data';
import { isSolanaPublicKey } from './address';
import { SOLANA_CHAIN_ID, SOL_NATIVE_TOKEN_ID } from './config';
import { findSolanaCommonToken } from './token-list';
import type { SolanaToken } from './types';

interface StaticTokenAdapterOptions {
  baseUrl: string;
  origin?: string;
}

export function adaptSolanaStaticTokenList(payload: TokenListPayload, options: StaticTokenAdapterOptions): SolanaToken[] {
  if (payload.chainId !== SOLANA_CHAIN_ID) return [];
  return payload.tokens
    .filter((token) => token.visible && token.address !== SOL_NATIVE_TOKEN_ID && isSolanaPublicKey(token.address))
    .map((token) => findSolanaCommonToken(token.address) ?? {
      id: token.address,
      mint: token.address,
      symbol: token.symbol,
      name: token.name ?? token.symbol,
      decimals: token.decimals,
      ...(token.logoUrl ? { logoUrl: resolveStaticDataUrl(options.baseUrl, token.logoUrl, options.origin) } : {}),
    });
}

async function loadStaticTokens(revalidate: boolean, signal?: AbortSignal): Promise<SolanaToken[]> {
  const baseUrl = getStaticDataBaseUrl();
  if (!baseUrl) return [];
  const result = await getDefaultStaticDataClient().getTokenList(SOLANA_CHAIN_ID, { revalidate, signal });
  if (result.source === 'unavailable') throw new Error('Static Solana token list is unavailable');
  return adaptSolanaStaticTokenList(result.data, { baseUrl });
}

export function loadCachedSolanaStaticTokens(): Promise<SolanaToken[]> {
  return loadStaticTokens(false);
}

export function refreshSolanaStaticTokens(options: { signal?: AbortSignal } = {}): Promise<SolanaToken[]> {
  return loadStaticTokens(true, options.signal);
}
