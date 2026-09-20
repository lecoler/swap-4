import type { Token } from '../../../domains/trading/types';
import { getCommonTokens, resolveDefaultTokenPair } from '../../../domains/tokens/common-tokens';
import { getCustomTokens } from '../../../domains/tokens/custom-tokens';
import { buildTokenRegistry } from '../../../domains/tokens/token-registry';
import { sameTokenAddress } from './swap-address-helpers';

export function fallbackTokens(chainId: number): Token[] {
  const commonTokens = getCommonTokens(chainId);
  if (commonTokens.length >= 2) {
    const { tokenIn, tokenOut } = resolveDefaultTokenPair(chainId, commonTokens);
    return [
      ...(tokenIn ? [tokenIn] : []),
      ...(tokenOut ? [tokenOut] : []),
      ...commonTokens.filter((token) => token.address !== tokenIn?.address && token.address !== tokenOut?.address),
    ];
  }
  throw new Error(`No common token pair configured for chain ${chainId}`);
}

export function initialTokenList(chainId: number): Token[] {
  // 无 loader 时只合并本地常用 token 与用户自定义 token；普通兑换不依赖远程 token list。
  return buildTokenRegistry(chainId, fallbackTokens(chainId), getCustomTokens(chainId)).tokens;
}

export function refreshTokenFromList(token: Token | undefined, tokens: Token[]): Token | undefined {
  if (!token) return undefined;
  return tokens.find((item) => sameTokenAddress(item.address, token.address)) ?? token;
}

export function includeSharedTokens(tokens: Token[], sharedTokens: readonly Token[]): Token[] {
  const additions = sharedTokens.filter((token) => !tokens.some((item) => (
    item.chainId === token.chainId && sameTokenAddress(item.address, token.address)
  )));
  return additions.length ? [...tokens, ...additions] : tokens;
}
