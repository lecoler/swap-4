import { describe, expect, it } from 'vitest';
import type { PreviewRequest } from '../../src/ecosystems/evm/domains/routefi/types';
import {
  buildQuoteRate,
  estimateAmountIn,
  estimateAmountOut,
  isQuoteRateUsable,
  QUOTE_RATE_TTL_MS,
} from '../../src/ecosystems/evm/features/swap/quote/quote-estimate';

const exactInputRequest: PreviewRequest = {
  chainId: 56,
  tokenIn: '0x0000000000000000000000000000000000000000',
  tokenOut: '0x55d398326f99059ff775485246999027b3197955',
  amountIn: '1000000000000000000',
  quoteSide: 'EXACT_INPUT',
  slippageBps: 50,
  feeMode: 'FROM_INPUT',
  feeConfigVersion: '7',
};

describe('quote estimate', () => {
  it('builds a quote rate from an exact-input preview', () => {
    const rate = buildQuoteRate(
      exactInputRequest,
      {
        previewQuoteId: 'pq_1',
        quoteSide: 'EXACT_INPUT',
        expectedAmountOut: '300000000000000000000',
        source: 'routefi-onchain',
      },
      'confirmed',
      1000,
    );

    expect(rate).toMatchObject({
      amountInUnits: '1000000000000000000',
      amountOutUnits: '300000000000000000000',
      source: 'confirmed',
      quoteSource: 'routefi-onchain',
    });
  });

  it('estimates output from a confirmed rate', () => {
    const rate = buildQuoteRate(
      exactInputRequest,
      { previewQuoteId: 'pq_1', quoteSide: 'EXACT_INPUT', expectedAmountOut: '300000000000000000000' },
      'confirmed',
    );

    expect(rate && estimateAmountOut('2000000000000000000', rate)).toBe('600000000000000000000');
  });

  it('estimates input for exact-output mode with rounding up', () => {
    const rate = buildQuoteRate(
      exactInputRequest,
      { previewQuoteId: 'pq_1', quoteSide: 'EXACT_INPUT', expectedAmountOut: '300000000000000000000' },
      'confirmed',
    );

    expect(rate && estimateAmountIn('1000000000000000000', rate)).toBe('3333333333333334');
  });

  it('keeps matching display rates until route invalidation and rejects mismatched pairs', () => {
    const rate = buildQuoteRate(
      exactInputRequest,
      { previewQuoteId: 'pq_1', quoteSide: 'EXACT_INPUT', expectedAmountOut: '300000000000000000000' },
      'seed',
      1000,
    );

    expect(rate && isQuoteRateUsable(rate, exactInputRequest, 1000 + QUOTE_RATE_TTL_MS - 1)).toBe(true);
    expect(rate && isQuoteRateUsable(rate, exactInputRequest, 1000 + QUOTE_RATE_TTL_MS + 1)).toBe(true);
    expect(
      rate &&
        isQuoteRateUsable(
          rate,
          { ...exactInputRequest, tokenOut: '0x1111111111111111111111111111111111111111' },
          1000,
        ),
    ).toBe(false);
  });
});
