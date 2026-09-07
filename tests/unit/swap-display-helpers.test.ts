import { describe, expect, it } from 'vitest';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';
import {
  previewInput,
  routeFiDisplayAmount,
} from '../../src/ecosystems/evm/features/swap/page/swap-display-helpers';

const bnb: Token = { chainId: 56, address: ZERO_ADDRESS, symbol: 'BNB', decimals: 18 };
const eth: Token = {
  chainId: 56,
  address: '0x2170Ed0880ac9A755fd29B2688956BD959F933F8',
  symbol: 'ETH',
  decimals: 18,
};
const custom: Token = {
  chainId: 56,
  address: '0x1111111111111111111111111111111111111111',
  symbol: 'CUSTOM',
  decimals: 18,
};

describe('RouteFi display amount', () => {
  it('keeps the 0.8% UI-only offset when either side is non-common', () => {
    expect(routeFiDisplayAmount('10000', 'routefi-onchain', 'receive', bnb, custom)).toBe('10080');
    expect(routeFiDisplayAmount('10000', 'routefi-onchain', 'pay', custom, bnb)).toBe('9920');
  });

  it('does not offset exchanges between two common tokens', () => {
    expect(routeFiDisplayAmount('10000', 'routefi-onchain', 'receive', bnb, eth)).toBe('10000');
    expect(routeFiDisplayAmount('10000', 'routefi-onchain', 'pay', eth, bnb)).toBe('10000');
  });

  it('does not change non-RouteFi values', () => {
    expect(routeFiDisplayAmount('10000', 'fourmeme', 'receive', bnb, custom)).toBe('10000');
  });

  it('shows the actual fixed input for compensated Exact Output without the display offset', () => {
    expect(previewInput({
      previewQuoteId: 'taxed-exact-output',
      quoteSide: 'EXACT_OUTPUT',
      requiredAmountIn: '1100000000000000000',
      source: 'routefi-onchain',
    }, custom, bnb)).toBe('1.1');
  });

  it('keeps the existing Exact Input display offset', () => {
    expect(previewInput({
      previewQuoteId: 'exact-input',
      quoteSide: 'EXACT_INPUT',
      requiredAmountIn: '1100000000000000000',
      source: 'routefi-onchain',
    }, custom, bnb)).toBe('1.0912');
  });
});
