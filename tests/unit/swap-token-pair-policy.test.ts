import { describe, expect, it } from 'vitest';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';
import {
  applySwapTokenPairSelection,
  BSC_UNIFIED_TOKEN_PAIR_ANCHOR_RESTRICTION_ENABLED,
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
const spyb = token('SPYB', '0x7138b48df7d98d7e3cc221bfe7192d0a178182d8');
const internalRaised = token('RAISED', '0x9999999999999999999999999999999999999999');
const v2Base = token('BASE', '0xbb73bb2505ac4643d5c0a99c2a1f34b3dfd09d11');
const v2Child: Token = {
  ...token('CHILD', '0x64e4fea6e4f3637025c7bcd878e2b238b01f7d4e'),
  v2Routing: {
    routerAddress: '0xc0e6eef914d7bb0d4e6f72bc64ed69383fdb06e4',
    additionalBaseAddresses: ['0xBB73BB2505AC4643D5C0A99C2A1F34B3DFD09D11'],
  },
};
const secondV2Child: Token = {
  ...token('CHILD-2', '0x3333333333333333333333333333333333333333'),
  v2Routing: {
    routerAddress: '0xc0e6eef914d7bb0d4e6f72bc64ed69383fdb06e4',
    additionalBaseAddresses: [v2Child.address],
  },
};
const commonV2Child: Token = {
  ...usdt,
  v2Routing: {
    routerAddress: '0xc0e6eef914d7bb0d4e6f72bc64ed69383fdb06e4',
    additionalBaseAddresses: [bnb.address],
  },
};
const availableTokens = [
  bnb,
  usdt,
  usdc,
  tokenA,
  tokenB,
  spyb,
  internalRaised,
  v2Base,
  v2Child,
  secondV2Child,
  commonV2Child,
];

describe('swap token pair policy', () => {
  it('keeps the BSC Unified arbitrary-pair restriction disabled by configuration', () => {
    expect(BSC_UNIFIED_TOKEN_PAIR_ANCHOR_RESTRICTION_ENABLED).toBe(false);
  });

  it('keeps an arbitrary BSC Unified pair when the pay token changes', () => {
    expect(applySwapTokenPairSelection({
      chainId: 56,
      current: { first: bnb, second: tokenA },
      side: 'first',
      selectedToken: tokenB,
      availableTokens,
    })).toEqual({ first: tokenB, second: tokenA, autoReplacedOpposite: false });
  });

  it('keeps an arbitrary BSC Unified pair when the receive token changes', () => {
    expect(applySwapTokenPairSelection({
      chainId: 56,
      current: { first: tokenA, second: usdt },
      side: 'second',
      selectedToken: tokenB,
      availableTokens,
    })).toEqual({ first: tokenA, second: tokenB, autoReplacedOpposite: false });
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

  it('keeps a BSC hot token as the one-sided anchor', () => {
    expect(applySwapTokenPairSelection({
      chainId: 56,
      current: { first: tokenA, second: bnb },
      side: 'second',
      selectedToken: spyb,
      availableTokens,
    })).toEqual({ first: tokenA, second: spyb, autoReplacedOpposite: false });
    expect(isAllowedStoredSwapPair(56, { first: tokenA, second: spyb })).toBe(true);
  });

  it('keeps the detected internal raised token as a session-only anchor', () => {
    expect(applySwapTokenPairSelection({
      chainId: 56,
      current: { first: tokenA, second: bnb },
      side: 'second',
      selectedToken: internalRaised,
      availableTokens,
      additionalAnchorAddresses: [internalRaised.address],
    })).toEqual({ first: tokenA, second: internalRaised, autoReplacedOpposite: false });
    expect(isAllowedStoredSwapPair(56, { first: tokenA, second: internalRaised })).toBe(true);
  });

  it('allows a configured V2 base token to remain opposite its child in both directions', () => {
    expect(applySwapTokenPairSelection({
      chainId: 56,
      current: { first: bnb, second: v2Child },
      side: 'first',
      selectedToken: v2Base,
      availableTokens,
    })).toEqual({ first: v2Base, second: v2Child, autoReplacedOpposite: false });

    expect(applySwapTokenPairSelection({
      chainId: 56,
      current: { first: v2Base, second: usdt },
      side: 'second',
      selectedToken: v2Child,
      availableTokens,
    })).toEqual({ first: v2Base, second: v2Child, autoReplacedOpposite: false });
  });

  it('does not apply V2 anchor restrictions while arbitrary BSC Unified pairs are enabled', () => {
    expect(applySwapTokenPairSelection({
      chainId: 56,
      current: { first: bnb, second: v2Child },
      side: 'first',
      selectedToken: tokenA,
      availableTokens,
    })).toEqual({ first: tokenA, second: v2Child, autoReplacedOpposite: false });

    expect(applySwapTokenPairSelection({
      chainId: 56,
      current: { first: bnb, second: v2Child },
      side: 'first',
      selectedToken: secondV2Child,
      availableTokens,
    })).toEqual({ first: secondV2Child, second: v2Child, autoReplacedOpposite: false });

    expect(applySwapTokenPairSelection({
      chainId: 56,
      current: { first: bnb, second: v2Child },
      side: 'first',
      selectedToken: commonV2Child,
      availableTokens,
    })).toEqual({ first: commonV2Child, second: v2Child, autoReplacedOpposite: false });
  });

  it('preserves arbitrary token pairs on migrated X Layer', () => {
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
    })).toEqual({ first: ethC, second: ethB, autoReplacedOpposite: false });
  });

  it('restores arbitrary pairs on migrated BSC, X Layer and PGP chains', () => {
    expect(isAllowedStoredSwapPair(56, { first: tokenA, second: tokenB })).toBe(true);
    expect(isAllowedStoredSwapPair(56, { first: tokenA, second: usdt })).toBe(true);
    expect(isAllowedStoredSwapPair(56, { first: v2Base, second: v2Child })).toBe(true);
    expect(isAllowedStoredSwapPair(56, { first: v2Child, second: v2Base })).toBe(true);
    expect(isAllowedStoredSwapPair(56, { first: tokenA, second: v2Child })).toBe(true);
    expect(isAllowedStoredSwapPair(56, { first: secondV2Child, second: v2Child })).toBe(true);
    expect(isAllowedStoredSwapPair(56, { first: commonV2Child, second: v2Child })).toBe(true);
    expect(isAllowedStoredSwapPair(56, { first: undefined, second: usdt })).toBe(false);
    const xLayerPair = {
      first: token('ETH-A', '0x3333333333333333333333333333333333333333', 196),
      second: token('ETH-B', '0x4444444444444444444444444444444444444444', 196),
    };
    expect(isAllowedStoredSwapPair(196, xLayerPair)).toBe(true);
    expect(isAllowedStoredSwapPair(860621, {
      first: { ...xLayerPair.first, chainId: 860621 },
      second: { ...xLayerPair.second, chainId: 860621 },
    })).toBe(true);
    expect(isAllowedStoredSwapPair(196, {
      ...xLayerPair,
      second: token('OKB', ZERO_ADDRESS, 196),
    })).toBe(true);
    expect(isAllowedStoredSwapPair(196, {
      first: token('BASE', '0x6666666666666666666666666666666666666666', 196),
      second: {
        ...token('CHILD', '0x7777777777777777777777777777777777777777', 196),
        v2Routing: {
          routerAddress: '0x8888888888888888888888888888888888888888',
          additionalBaseAddresses: ['0x6666666666666666666666666666666666666666'],
        },
      },
    })).toBe(true);
  });
});
