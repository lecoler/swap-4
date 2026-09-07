import { describe, expect, it } from 'vitest';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';
import { applyTokenPairSelection } from '../../src/ecosystems/evm/domains/tokens/token-pair-selection';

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

const usdc: Token = {
  chainId: 56,
  address: '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d',
  symbol: 'USDC',
  name: 'USD Coin',
  decimals: 18,
};

describe('applyTokenPairSelection', () => {
  it('moves the first side old token to the second side when selecting a duplicated first token', () => {
    expect(applyTokenPairSelection({ first: bnb, second: usdt }, 'first', usdt)).toEqual({
      first: usdt,
      second: bnb,
    });
  });

  it('moves the second side old token to the first side when selecting a duplicated second token', () => {
    expect(applyTokenPairSelection({ first: bnb, second: usdt }, 'second', bnb)).toEqual({
      first: usdt,
      second: bnb,
    });
  });

  it('clears the opposite side when the selected side had no old token', () => {
    expect(applyTokenPairSelection({ first: undefined, second: usdt }, 'first', usdt)).toEqual({
      first: usdt,
      second: undefined,
    });
  });

  it('keeps the opposite token when selecting a different token', () => {
    expect(applyTokenPairSelection({ first: bnb, second: usdt }, 'first', usdc)).toEqual({
      first: usdc,
      second: usdt,
    });
  });
});
