import { describe, expect, it } from 'vitest';
import type { NativeWrapPair } from '../../src/ecosystems/evm/domains/tokens/wrapped-native';
import { nativeWrapTxTitle } from '../../src/ecosystems/evm/features/swap/page/swap-native-wrap-helpers';

const pair: NativeWrapPair = {
  direction: 'wrap',
  nativeSymbol: 'ETH',
  wrappedSymbol: 'WETH',
  wrappedAddress: '0x4200000000000000000000000000000000000006',
  decimals: 18,
};

describe('native wrap transaction labels', () => {
  it('uses the generic transaction title for wrapping and unwrapping', () => {
    expect(nativeWrapTxTitle(pair)).toBe('交易');
    expect(nativeWrapTxTitle({ ...pair, direction: 'unwrap' })).toBe('交易');
  });
});
