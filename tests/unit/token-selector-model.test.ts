import { describe, expect, it } from 'vitest';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';
import { filterTokens, getPopularTokens } from '../../src/ecosystems/evm/domains/tokens/token-selector-model';
import {
  getCommonTokens,
  isCommonToken,
  isCommonTokenAddress,
  mergeCommonTokens,
} from '../../src/ecosystems/evm/domains/tokens/common-tokens';

const bnb: Token = {
  chainId: 56,
  address: '0x0000000000000000000000000000000000000000',
  symbol: 'BNB',
  name: 'BNB',
  decimals: 18,
};

const usdt: Token = {
  chainId: 56,
  address: '0x55d398326f99059ff775485246999027b3197955',
  symbol: 'USDT',
  name: 'Tether USD',
  decimals: 18,
};

const custom: Token = {
  chainId: 56,
  address: '0x1111111111111111111111111111111111111111',
  symbol: 'W',
  name: 'W Custom',
  decimals: 18,
  imported: true,
};

describe('token selector model', () => {
  it('filters tokens by symbol, name, or address', () => {
    expect(filterTokens([bnb, usdt, custom], 'usd')).toEqual([usdt]);
    expect(filterTokens([bnb, usdt, custom], 'w custom')).toEqual([custom]);
    expect(filterTokens([bnb, usdt, custom], '111111')).toEqual([custom]);
  });

  it('keeps original order for empty search', () => {
    expect(filterTokens([custom, bnb, usdt], '   ')).toEqual([custom, bnb, usdt]);
  });

  it('returns chain popular tokens without imported tokens', () => {
    const popular = getPopularTokens([custom, usdt, bnb], 56);

    expect(popular.map((token) => token.symbol)).toEqual(['BNB', 'WBNB', 'ETH', 'USDT', 'USDC', 'USD1', 'FIST']);
    expect(popular.find((token) => token.symbol === 'USDT')).toBe(usdt);
  });

  it('defines chain-scoped common tokens for every production EVM chain', () => {
    expect(getCommonTokens(56).map((token) => token.symbol)).toEqual(['BNB', 'WBNB', 'ETH', 'USDT', 'USDC', 'USD1', 'FIST']);
    expect(getCommonTokens(1).map((token) => token.symbol)).toEqual(['ETH', 'WETH', 'USDC', 'USDT', 'DAI']);
    expect(getCommonTokens(8453).map((token) => token.symbol)).toEqual(['ETH', 'WETH', 'USDC', 'EURC']);
    expect(getCommonTokens(42161).map((token) => token.symbol)).toEqual([
      'ETH',
      'WETH',
      'USDC',
      'USD₮0',
      'DAI',
    ]);
    expect(getCommonTokens(860621).map((token) => token.symbol)).toEqual([
      'PGA',
      'WPGA',
      'FIST',
      'BTCD',
    ]);
    expect(getCommonTokens(196).map((token) => token.symbol)).toEqual([
      'OKB',
      'WOKB',
      'USDC',
      'WETH',
      'USDT',
      'USD₮0',
    ]);
  });

  it('detects common tokens by chain and address', () => {
    expect(isCommonToken(bnb)).toBe(true);
    expect(isCommonToken({ ...bnb, address: '0x1111111111111111111111111111111111111111', symbol: 'W' })).toBe(false);
    expect(isCommonTokenAddress(56, bnb.address)).toBe(true);
    expect(isCommonTokenAddress(56, '0x2170Ed0880ac9A755fd29B2688956BD959F933F8')).toBe(true);
    expect(isCommonTokenAddress(56, '0x8D0D000EE44948FC98C9B98A4FA4921476F08B0D')).toBe(true);
    expect(isCommonTokenAddress(56, '0xc9882def23bc42d53895b8361d0b1edc7570bc6a')).toBe(true);
    expect(isCommonTokenAddress(56, '0x1111111111111111111111111111111111111111')).toBe(false);
  });

  it('adds missing common tokens to base token lists', () => {
    const merged = mergeCommonTokens(56, [bnb, usdt]);

    expect(merged.map((token) => token.symbol)).toEqual(['BNB', 'USDT', 'WBNB', 'ETH', 'USDC', 'USD1', 'FIST']);
  });
});
