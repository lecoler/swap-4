import { describe, expect, it } from 'vitest';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import { resolveEvmRankingPurchasePair } from '../../src/ecosystems/evm/features/swap/core/ranking-purchase';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';

const bnb: Token = { chainId: 56, address: ZERO_ADDRESS, symbol: 'BNB', decimals: 18 };
const usdt: Token = {
  chainId: 56,
  address: '0x55d398326f99059ff775485246999027b3197955',
  symbol: 'USDT',
  decimals: 18,
};
const usdc: Token = {
  chainId: 56,
  address: '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d',
  symbol: 'USDC',
  decimals: 18,
};
const usd1: Token = {
  chainId: 56,
  address: '0x8d0d000ee44948fc98c9b98a4fa4921476f08b0d',
  symbol: 'USD1',
  decimals: 18,
};
const tokenA: Token = {
  chainId: 56,
  address: '0x1111111111111111111111111111111111111112',
  symbol: 'AAA',
  decimals: 18,
};
const tokenB: Token = {
  chainId: 56,
  address: '0x2222222222222222222222222222222222222223',
  symbol: 'BBB',
  decimals: 18,
};

const tokens = [bnb, usdt, usdc, usd1, tokenA, tokenB];

describe('EVM ranking purchase pair', () => {
  it('prefers the current upper common token when both sides are common', () => {
    expect(resolveEvmRankingPurchasePair({
      chainId: 56,
      address: `0x${tokenA.address.slice(2).toUpperCase()}`,
      tokens,
      currentTokenIn: usdt,
      currentTokenOut: usdc,
    }))
      .toEqual({ tokenIn: usdt, tokenOut: tokenA });
  });

  it('uses the current lower common token when the upper token is not common', () => {
    expect(resolveEvmRankingPurchasePair({
      chainId: 56,
      address: tokenA.address,
      tokens,
      currentTokenIn: tokenB,
      currentTokenOut: usdc,
    }))
      .toEqual({ tokenIn: usdc, tokenOut: tokenA });
  });

  it('falls back to the current chain native token when neither side is common', () => {
    expect(resolveEvmRankingPurchasePair({
      chainId: 56,
      address: tokenA.address,
      tokens,
      currentTokenIn: tokenB,
      currentTokenOut: undefined,
    }))
      .toEqual({ tokenIn: bnb, tokenOut: tokenA });
  });

  it('does not select the ranking target itself as the payment token', () => {
    expect(resolveEvmRankingPurchasePair({
      chainId: 56,
      address: usd1.address,
      tokens,
      currentTokenIn: usd1,
      currentTokenOut: usdt,
    }))
      .toEqual({ tokenIn: usdt, tokenOut: usd1 });

    expect(resolveEvmRankingPurchasePair({
      chainId: 56,
      address: usd1.address,
      tokens,
      currentTokenIn: tokenA,
      currentTokenOut: usd1,
    }))
      .toEqual({ tokenIn: bnb, tokenOut: usd1 });
  });

  it('rejects unknown, native, and wrong-chain targets', () => {
    const currentPair = { currentTokenIn: usdt, currentTokenOut: usdc };
    expect(resolveEvmRankingPurchasePair({
      chainId: 56,
      address: ZERO_ADDRESS,
      tokens,
      ...currentPair,
    })).toBeUndefined();
    expect(resolveEvmRankingPurchasePair({
      chainId: 56,
      address: '0x1111111111111111111111111111111111111111',
      tokens,
      ...currentPair,
    }))
      .toBeUndefined();
    expect(resolveEvmRankingPurchasePair({
      chainId: 56,
      address: usd1.address,
      tokens: [bnb, { ...usd1, chainId: 1 }],
      ...currentPair,
    })).toBeUndefined();
  });
});
