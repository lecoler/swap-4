import { describe, expect, it } from 'vitest';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';
import {
  previewInput,
  previewOutput,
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
  it.each(['routefi-onchain', 'unified-single-plan-v7', 'swap-aggregator'])('keeps %s display policy separate from executable amounts', (source) => {
    const preview = { previewQuoteId: 'display-only', source, quoteSide: 'EXACT_INPUT' as const,
      expectedAmountOut: '10000', amountOutMin: '9900' };
    expect(previewOutput(preview, bnb, { ...custom, decimals: 4 })).toBe('1.008');
    expect(preview.expectedAmountOut).toBe('10000');
    expect(preview.amountOutMin).toBe('9900');
  });

  it('preserves the BSC Unified Exact Output display offset', () => {
    expect(previewInput({ previewQuoteId: 'unified-eo', source: 'unified-single-plan-v7',
      quoteSide: 'EXACT_OUTPUT', requiredAmountIn: '1000000000000000000' }, custom, bnb)).toBe('0.992');
  });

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

  it('keeps common-pair exemption for the new aggregator', () => {
    const eth: Token = { chainId: 4663, address: ZERO_ADDRESS, symbol: 'ETH', decimals: 18 };
    const usdg: Token = { chainId: 4663, address: '0x5fc5360d0400a0fd4f2af552add042d716f1d168', symbol: 'USDG', decimals: 6 };
    expect(routeFiDisplayAmount('10000', 'swap-aggregator', 'receive', eth, usdg)).toBe('10000');
    expect(routeFiDisplayAmount('10000', 'swap-aggregator', 'pay', usdg, eth)).toBe('10000');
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
