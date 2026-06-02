import { describe, expect, it } from 'vitest';
import type { Token } from '../routefi/types';
import { filterTokens, getPopularTokens } from '../tokens/token-selector-model';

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
  symbol: 'MOMO',
  name: 'Momo Custom',
  decimals: 18,
  imported: true,
};

describe('token selector model', () => {
  it('filters tokens by symbol, name, or address', () => {
    expect(filterTokens([bnb, usdt, custom], 'usd')).toEqual([usdt]);
    expect(filterTokens([bnb, usdt, custom], 'momo custom')).toEqual([custom]);
    expect(filterTokens([bnb, usdt, custom], '111111')).toEqual([custom]);
  });

  it('keeps original order for empty search', () => {
    expect(filterTokens([custom, bnb, usdt], '   ')).toEqual([custom, bnb, usdt]);
  });

  it('returns chain popular tokens without imported tokens', () => {
    expect(getPopularTokens([custom, usdt, bnb], 56)).toEqual([bnb, usdt]);
  });
});
