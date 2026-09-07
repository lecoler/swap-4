import { describe, expect, it } from 'vitest';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import { getNativeWrapPair, getWrappedNative } from '../../src/ecosystems/evm/domains/tokens/wrapped-native';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';

const bnb: Token = { chainId: 56, address: ZERO_ADDRESS, symbol: 'BNB', decimals: 18 };
const wbnb: Token = { chainId: 56, address: '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c', symbol: 'WBNB', decimals: 18 };

describe('wrapped native config', () => {
  it('exposes configured wrapped native by chain', () => {
    expect(getWrappedNative(56)?.symbol).toBe('WBNB');
    expect(getWrappedNative(1)).toEqual({
      symbol: 'WETH',
      address: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
      decimals: 18,
      standard: 'weth9',
    });
    expect(getWrappedNative(8453)).toEqual({
      symbol: 'WETH',
      address: '0x4200000000000000000000000000000000000006',
      decimals: 18,
      standard: 'weth9',
    });
    expect(getWrappedNative(196)).toEqual({
      symbol: 'WOKB',
      address: '0xe538905cf8410324e03A5A23C1c177a474D59b2b',
      decimals: 18,
      standard: 'weth9',
    });
  });

  it('detects native to wrapped direction without hardcoding BNB', () => {
    expect(getNativeWrapPair(56, bnb, wbnb)?.direction).toBe('wrap');
  });

  it('detects wrapped to native direction', () => {
    expect(getNativeWrapPair(56, wbnb, bnb)?.direction).toBe('unwrap');
  });

  it('does not match unrelated pairs', () => {
    const usdt: Token = { chainId: 56, address: '0x55d398326f99059ff775485246999027b3197955', symbol: 'USDT', decimals: 18 };
    expect(getNativeWrapPair(56, bnb, usdt)).toBeUndefined();
    expect(getNativeWrapPair(56, usdt, wbnb)).toBeUndefined();
  });
});
