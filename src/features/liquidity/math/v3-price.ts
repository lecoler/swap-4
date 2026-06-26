import { ZERO_ADDRESS } from '../../../config/chains';
import type { Token } from '../../../domains/routefi/types';
import { decimalToUnits } from '../../../shared/amount';

export interface V3SortedTokens {
  token0: Token;
  token1: Token;
  token0Address: `0x${string}`;
  token1Address: `0x${string}`;
}

function normalizeAddress(address: string): `0x${string}` {
  return address.toLowerCase() as `0x${string}`;
}

function isNativeToken(token: Token): boolean {
  return token.address.toLowerCase() === ZERO_ADDRESS;
}

function toV3Address(token: Token, wrappedNative?: `0x${string}`): `0x${string}` {
  if (!isNativeToken(token)) return normalizeAddress(token.address);
  if (!wrappedNative) throw new Error('V3 wrapped native token is missing');
  return normalizeAddress(wrappedNative);
}

function sqrt(value: bigint): bigint {
  if (value < 0n) throw new Error('square root only supports positive integers');
  if (value < 2n) return value;
  let x0 = value / 2n;
  let x1 = (x0 + value / x0) / 2n;
  while (x1 < x0) {
    x0 = x1;
    x1 = (x0 + value / x0) / 2n;
  }
  return x0;
}

export function sortV3Tokens(tokenA: Token, tokenB: Token, wrappedNative?: `0x${string}`): V3SortedTokens {
  const addressA = toV3Address(tokenA, wrappedNative);
  const addressB = toV3Address(tokenB, wrappedNative);
  if (addressA === addressB) throw new Error('V3 token pair must be different');
  const tokenAIsToken0 = addressA.toLowerCase() < addressB.toLowerCase();
  return {
    token0: tokenAIsToken0 ? tokenA : tokenB,
    token1: tokenAIsToken0 ? tokenB : tokenA,
    token0Address: tokenAIsToken0 ? addressA : addressB,
    token1Address: tokenAIsToken0 ? addressB : addressA,
  };
}

export function encodeSqrtRatioX96(amount1: bigint, amount0: bigint): bigint {
  if (amount0 <= 0n || amount1 <= 0n) throw new Error('V3 initial price must be greater than 0');
  const ratioX192 = (amount1 << 192n) / amount0;
  return sqrt(ratioX192);
}

export function encodeInitialSqrtPriceX96(priceToken1PerToken0: string, token0: Token, token1: Token): bigint {
  // V3 初始化价格方向固定为 1 token0 = ? token1；这里把用户输入的人类价格转为原始单位比例。
  const amount1 = BigInt(decimalToUnits(priceToken1PerToken0, token1.decimals));
  const amount0 = 10n ** BigInt(token0.decimals);
  return encodeSqrtRatioX96(amount1, amount0);
}
