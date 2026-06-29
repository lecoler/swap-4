import { getChain, ZERO_ADDRESS } from '../../../config/chains';
import type { Token } from '../../../domains/routefi/types';
import { getCommonTokens, resolveDefaultTokenPair } from '../../../domains/tokens/common-tokens';
import { getCustomTokens } from '../../../domains/tokens/custom-tokens';
import { buildTokenRegistry } from '../../../domains/tokens/token-registry';
import type { EditedSide } from '../core/quote-mode';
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
  const chain = getChain(chainId);
  const native: Token = {
    chainId,
    address: ZERO_ADDRESS,
    symbol: chain.nativeCurrency.symbol,
    name: chain.nativeCurrency.name,
    decimals: chain.nativeCurrency.decimals,
  };
  const stable: Token = {
    chainId,
    address:
      chainId === 56
        ? '0x55d398326f99059ff775485246999027b3197955'
        : '0xdac17f958d2ee523a2206206994597c13d831ec7',
    symbol: 'USDT',
    name: 'Tether USD',
    decimals: chainId === 1 ? 6 : 18,
  };
  return [native, stable];
}

export function initialTokenList(chainId: number): Token[] {
  // 无 loader 时只合并本地常用 token 与用户自定义 token；普通兑换不依赖远程 token list。
  return buildTokenRegistry(chainId, fallbackTokens(chainId), getCustomTokens(chainId)).tokens;
}

export function refreshTokenFromList(token: Token | undefined, tokens: Token[]): Token | undefined {
  if (!token) return undefined;
  return tokens.find((item) => sameTokenAddress(item.address, token.address)) ?? token;
}

export function resolveDefaultOppositeToken(chainId: number, side: EditedSide, selectedToken: Token, tokens: Token[]): Token | undefined {
  const defaults = resolveDefaultTokenPair(chainId, tokens.length ? tokens : fallbackTokens(chainId));
  const preferred = side === 'pay' ? defaults.tokenOut : defaults.tokenIn;
  const fallback = side === 'pay' ? defaults.tokenIn : defaults.tokenOut;
  if (preferred && !sameTokenAddress(preferred.address, selectedToken.address)) return preferred;
  if (fallback && !sameTokenAddress(fallback.address, selectedToken.address)) return fallback;
  return undefined;
}
