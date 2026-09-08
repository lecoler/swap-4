import { loadCachedTokenList, refreshTokenList } from '../../../domains/tokens/load-token-list';
import type { Token } from '../../../domains/trading/types';
import { mergeRegisteredInternalListingTokens } from '../../../domains/tokens/internal-listing-token';

export async function loadSwapTokenList(chainId: number): Promise<Token[]> {
  return mergeRegisteredInternalListingTokens(chainId, await loadCachedTokenList(chainId));
}

export function refreshSwapTokenList(
  chainId: number,
  signal?: AbortSignal,
  refreshPayload = false,
): Promise<Token[]> {
  return refreshTokenList(chainId, { signal, refreshPayload });
}

export function buildTokenListSignature(tokens: Token[]): string {
  return tokens
    .map((token) =>
      `${token.address}:${token.symbol}:${token.decimals}:${token.logoUrl ?? ''}:${JSON.stringify(token.v2Routing ?? null)}`)
    .join('|');
}

export async function refreshIfChanged(
  chainId: number,
  current: Token[],
  signal?: AbortSignal,
): Promise<Token[] | undefined> {
  const merged = mergeRegisteredInternalListingTokens(
    chainId,
    await refreshSwapTokenList(chainId, signal, false),
  );
  return buildTokenListSignature(current) === buildTokenListSignature(merged) ? undefined : merged;
}
