import { describe, expect, it } from 'vitest';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';
import {
  internalRaisedMatches,
  resolveDisplayedInternalRaisedAddress,
} from '../../src/ecosystems/evm/features/swap/page/swap-internal-mode-helpers';

const bnb: Token = { chainId: 56, address: ZERO_ADDRESS, symbol: 'BNB', decimals: 18 };
const wbnb = '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c';

describe('internal mode quote-token matching', () => {
  it('preserves native/wrapped equivalence for existing internal modes', () => {
    expect(internalRaisedMatches('flap', 56, wbnb, bnb)).toBe(true);
    expect(resolveDisplayedInternalRaisedAddress('flap', 56, wbnb, bnb)).toBe(ZERO_ADDRESS);
  });

  it('normalizes OpenFour WBNB quote assets to native BNB', () => {
    expect(internalRaisedMatches('openfour', 56, wbnb, bnb)).toBe(true);
    expect(resolveDisplayedInternalRaisedAddress('openfour', 56, wbnb)).toBe(ZERO_ADDRESS);
  });

  it('requires exact quote-token identity for Cheese', () => {
    expect(internalRaisedMatches('cheese', 56, wbnb, bnb)).toBe(false);
    expect(resolveDisplayedInternalRaisedAddress('cheese', 56, wbnb, bnb)).toBe(wbnb);
    expect(internalRaisedMatches('cheese', 56, ZERO_ADDRESS, bnb)).toBe(true);
  });
});
