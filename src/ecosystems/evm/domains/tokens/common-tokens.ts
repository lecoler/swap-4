import type { Token } from '../routefi/types';
import { getLoadedEvmFeatureProfiles } from '../../config/chain-feature-profiles';
import { ZERO_ADDRESS } from '../../config/chain-addresses';

function normalizeAddress(address: string): string {
  return address.toLowerCase();
}

export function getCommonTokens(chainId: number): Token[] {
  return [...(getLoadedEvmFeatureProfiles(chainId).tokens?.commonTokens ?? [])];
}

export function isCommonTokenAddress(chainId: number, address: string): boolean {
  const normalized = normalizeAddress(address);
  return getCommonTokens(chainId).some((token) => normalizeAddress(token.address) === normalized);
}

export function isCommonToken(token: Token | undefined): boolean {
  return Boolean(token && isCommonTokenAddress(token.chainId, token.address));
}

export function isCommonTokenPair(tokenIn: Token | undefined, tokenOut: Token | undefined): boolean {
  return Boolean(tokenIn && tokenOut && tokenIn.chainId === tokenOut.chainId && isCommonToken(tokenIn) && isCommonToken(tokenOut));
}

export function mergeCommonTokens(chainId: number, tokens: Token[]): Token[] {
  const merged = [...tokens];
  const known = new Set(tokens.map((token) => normalizeAddress(token.address)));
  for (const token of getCommonTokens(chainId)) {
    if (!known.has(normalizeAddress(token.address))) {
      merged.push(token);
      known.add(normalizeAddress(token.address));
    }
  }
  return merged;
}

export function resolveDefaultTokenPair(chainId: number, tokens: Token[]): { tokenIn?: Token; tokenOut?: Token } {
  const tokenIn = tokens.find((token) => normalizeAddress(token.address) === ZERO_ADDRESS) ?? tokens[0];
  const preferredOut = getLoadedEvmFeatureProfiles(chainId).tokens?.defaultTokenOutAddress;
  const tokenOut =
    tokens.find((token) => preferredOut && normalizeAddress(token.address) === normalizeAddress(preferredOut)) ??
    tokens.find((token) => normalizeAddress(token.address) !== normalizeAddress(tokenIn?.address ?? ''));
  return { tokenIn, tokenOut };
}
