import '../fixtures/legacy-bsc-profile';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../src/ecosystems/evm/domains/unified/core/chain-engine', () => ({
  isUnifiedSwapRuntime: (chainId: number) => chainId === 56,
}));

import {
  inferStandardOnchainQuoteFeeMode,
  resolveOnchainQuoteFeeModePolicy,
} from '../../src/ecosystems/evm/features/swap/core/quote-mode';

const usdt = '0x55d398326f99059ff775485246999027b3197955';
const tokenA = '0x1111111111111111111111111111111111111111';
const tokenB = '0x2222222222222222222222222222222222222222';

describe('BSC Unified token-pair quote policy', () => {
  it('allows arbitrary pairs when the shared anchor restriction switch is disabled', () => {
    expect(inferStandardOnchainQuoteFeeMode(56, tokenA, tokenB)).toBe('FROM_OUTPUT_CONVERT');
    expect(resolveOnchainQuoteFeeModePolicy(56, tokenA, tokenB)).toEqual({
      allowed: true,
      feeMode: 'FROM_OUTPUT_CONVERT',
    });
  });

  it('keeps the existing fee mode for pairs that already contain a common token', () => {
    expect(inferStandardOnchainQuoteFeeMode(56, usdt, tokenA)).toBe('FROM_INPUT');
    expect(inferStandardOnchainQuoteFeeMode(56, tokenA, usdt)).toBe('FROM_OUTPUT');
  });
});
