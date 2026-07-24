import { describe, expect, it } from 'vitest';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';
import {
  applySwapTokenPairSelection,
  isAllowedStoredSwapPair,
} from '../../src/ecosystems/evm/features/swap/core/swap-token-pair-policy';

function token(symbol: string, address: `0x${string}`, chainId = 56): Token {
  return { chainId, address, symbol, name: symbol, decimals: 18 };
}

const bnb = token('BNB', ZERO_ADDRESS);
const usdt = token('USDT', '0x55d398326f99059ff775485246999027b3197955');
const usdc = token('USDC', '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d');
const tokenA = token('A', '0x1111111111111111111111111111111111111111');
const tokenB = token('B', '0x2222222222222222222222222222222222222222');
const availableTokens = [bnb, usdt, usdc, tokenA, tokenB];

describe('swap token pair policy', () => {
  it('keeps the selected pay token and replaces the opposite token with BNB when both would be non-common', () => {
    expect(applySwapTokenPairSelection({
      chainId: 56,
      current: { first: bnb, second: tokenA },
      side: 'first',
      selectedToken: tokenB,
      availableTokens,
    })).toEqual({ first: tokenB, second: bnb, autoReplacedOpposite: true });
  });

  it('keeps the selected receive token and replaces the opposite token with BNB when both would be non-common', () => {
    expect(applySwapTokenPairSelection({
      chainId: 56,
      current: { first: tokenA, second: usdt },
      side: 'second',
      selectedToken: tokenB,
      availableTokens,
    })).toEqual({ first: bnb, second: tokenB, autoReplacedOpposite: true });
  });

  it('keeps the existing common token when replacing only the non-common side', () => {
    expect(applySwapTokenPairSelection({
      chainId: 56,
      current: { first: tokenA, second: usdt },
      side: 'first',
      selectedToken: tokenB,
      availableTokens,
    })).toEqual({ first: tokenB, second: usdt, autoReplacedOpposite: false });
  });

  it('allows common-to-common pairs without replacing the opposite side', () => {
    expect(applySwapTokenPairSelection({
      chainId: 56,
      current: { first: bnb, second: usdt },
      side: 'first',
      selectedToken: usdc,
      availableTokens,
    })).toEqual({ first: usdc, second: usdt, autoReplacedOpposite: false });
  });

  it('preserves the existing duplicate-token swap behavior before checking the anchor', () => {
    expect(applySwapTokenPairSelection({
      chainId: 56,
      current: { first: bnb, second: tokenA },
      side: 'first',
      selectedToken: tokenA,
      availableTokens,
    })).toEqual({ first: tokenA, second: bnb, autoReplacedOpposite: false });
  });

  it('enforces the RouteFi anchor on X Layer', () => {
    const okb = token('OKB', ZERO_ADDRESS, 196);
    const ethA = token('ETH-A', '0x3333333333333333333333333333333333333333', 196);
    const ethB = token('ETH-B', '0x4444444444444444444444444444444444444444', 196);
    const ethC = token('ETH-C', '0x5555555555555555555555555555555555555555', 196);
    expect(applySwapTokenPairSelection({
      chainId: 196,
      current: { first: ethA, second: ethB },
      side: 'first',
      selectedToken: ethC,
      availableTokens: [okb, ethA, ethB, ethC],
    })).toEqual({ first: ethC, second: okb, autoReplacedOpposite: true });
  });

  it('validates stored pairs only on RouteFi-enabled chains', () => {
    expect(isAllowedStoredSwapPair(56, { first: tokenA, second: tokenB })).toBe(false);
    expect(isAllowedStoredSwapPair(56, { first: tokenA, second: usdt })).toBe(true);
    expect(isAllowedStoredSwapPair(56, { first: undefined, second: usdt })).toBe(false);
    const xLayerPair = {
      first: token('ETH-A', '0x3333333333333333333333333333333333333333', 196),
      second: token('ETH-B', '0x4444444444444444444444444444444444444444', 196),
    };
    expect(isAllowedStoredSwapPair(196, xLayerPair)).toBe(false);
    expect(isAllowedStoredSwapPair(196, {
      ...xLayerPair,
      second: token('OKB', ZERO_ADDRESS, 196),
    })).toBe(true);
  });
});
