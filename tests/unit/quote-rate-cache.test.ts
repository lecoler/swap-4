import { beforeEach, describe, expect, it } from 'vitest';
import type { PreviewRequest } from '../../src/ecosystems/evm/domains/routefi/types';
import {
  buildQuoteRateCacheKey,
  clearQuoteRateCache,
  getCachedQuoteRate,
  QUOTE_RATE_CACHE_MAX_ENTRIES,
  setCachedQuoteRate,
} from '../../src/ecosystems/evm/features/swap/quote/quote-rate-cache';
import { QUOTE_RATE_TTL_MS, type QuoteRate } from '../../src/ecosystems/evm/features/swap/quote/quote-estimate';

const request: PreviewRequest = {
  chainId: 56,
  tokenIn: '0x0000000000000000000000000000000000000000',
  tokenOut: '0x55d398326f99059ff775485246999027b3197955',
  amountIn: '100000000000000000',
  quoteSide: 'EXACT_INPUT',
  slippageBps: 100,
  feeMode: 'FROM_OUTPUT',
  feeConfigVersion: '8',
};

function rate(updatedAt: number, amountOutUnits = '300'): QuoteRate {
  return {
    chainId: 56,
    tokenIn: request.tokenIn,
    tokenOut: request.tokenOut,
    quoteSide: request.quoteSide,
    amountInUnits: '100',
    amountOutUnits,
    updatedAt,
    source: 'seed',
  };
}

describe('quote rate cache', () => {
  beforeEach(() => clearQuoteRateCache());

  it('isolates exact-input and exact-output rates', () => {
    const exactInputKey = buildQuoteRateCacheKey(request, 'routefi');
    const exactOutputRequest: PreviewRequest = {
      ...request,
      quoteSide: 'EXACT_OUTPUT',
      amountIn: undefined,
      amountOut: '300',
    };
    const exactOutputKey = buildQuoteRateCacheKey(exactOutputRequest, 'routefi');

    expect(exactOutputKey).not.toBe(exactInputKey);
  });

  it('isolates fee, slippage, config and source contexts', () => {
    const base = buildQuoteRateCacheKey(request, 'routefi');
    expect(buildQuoteRateCacheKey({ ...request, feeMode: 'FROM_INPUT' }, 'routefi')).not.toBe(base);
    expect(buildQuoteRateCacheKey({ ...request, slippageBps: 500 }, 'routefi')).not.toBe(base);
    expect(buildQuoteRateCacheKey({ ...request, feeConfigVersion: '9' }, 'routefi')).not.toBe(base);
    expect(buildQuoteRateCacheKey(request, 'fourmeme')).not.toBe(base);
  });

  it('keeps rates until route invalidation instead of expiring by time', () => {
    const key = buildQuoteRateCacheKey(request, 'routefi');
    setCachedQuoteRate(key, rate(1_000));

    expect(getCachedQuoteRate(key, 1_000 + QUOTE_RATE_TTL_MS)).toBeDefined();
    expect(getCachedQuoteRate(key, 1_001 + QUOTE_RATE_TTL_MS)).toBeDefined();
  });

  it('evicts the least recently used entry at the size limit', () => {
    for (let index = 0; index < QUOTE_RATE_CACHE_MAX_ENTRIES; index += 1) {
      setCachedQuoteRate(`rate-${index}`, rate(1_000, String(index + 1)));
    }
    expect(getCachedQuoteRate('rate-0', 1_000)).toBeDefined();

    setCachedQuoteRate('rate-overflow', rate(1_000, '999'));

    expect(getCachedQuoteRate('rate-1', 1_000)).toBeUndefined();
    expect(getCachedQuoteRate('rate-0', 1_000)).toBeDefined();
    expect(getCachedQuoteRate('rate-overflow', 1_000)).toBeDefined();
  });
});
