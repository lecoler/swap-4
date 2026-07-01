import { describe, expect, it } from 'vitest';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import { getNativeWrapPair, getWrappedNative } from '../../src/ecosystems/evm/domains/tokens/wrapped-native';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';

const bnb: Token = { chainId: 56, address: ZERO_ADDRESS, symbol: 'BNB', decimals: 18 };
const wbnb: Token = { chainId: 56, address: '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c', symbol: 'WBNB', decimals: 18 };
const eth: Token = { chainId: 1, address: ZERO_ADDRESS, symbol: 'ETH', decimals: 18 };
const weth: Token = { chainId: 1, address: '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2', symbol: 'WETH', decimals: 18 };
const baseEth: Token = { chainId: 8453, address: ZERO_ADDRESS, symbol: 'ETH', decimals: 18 };
const baseWeth: Token = { chainId: 8453, address: '0x4200000000000000000000000000000000000006', symbol: 'WETH', decimals: 18 };

describe('wrapped native config', () => {
  it('exposes configured wrapped native by chain', () => {
    expect(getWrappedNative(56)?.symbol).toBe('WBNB');
    expect(getWrappedNative(1)?.symbol).toBe('WETH');
    expect(getWrappedNative(8453)?.symbol).toBe('WETH');
    expect(getWrappedNative(196)).toBeUndefined();
  });

  it('detects native to wrapped direction without hardcoding BNB', () => {
    expect(getNativeWrapPair(56, bnb, wbnb)?.direction).toBe('wrap');
    expect(getNativeWrapPair(1, eth, weth)?.direction).toBe('wrap');
    expect(getNativeWrapPair(8453, baseEth, baseWeth)?.direction).toBe('wrap');
  });

  it('detects wrapped to native direction', () => {
    expect(getNativeWrapPair(56, wbnb, bnb)?.direction).toBe('unwrap');
    expect(getNativeWrapPair(1, weth, eth)?.direction).toBe('unwrap');
    expect(getNativeWrapPair(8453, baseWeth, baseEth)?.direction).toBe('unwrap');
  });

  it('does not match unrelated pairs', () => {
    const usdt: Token = { chainId: 56, address: '0x55d398326f99059ff775485246999027b3197955', symbol: 'USDT', decimals: 18 };
    expect(getNativeWrapPair(56, bnb, usdt)).toBeUndefined();
    expect(getNativeWrapPair(56, usdt, wbnb)).toBeUndefined();
  });
});
