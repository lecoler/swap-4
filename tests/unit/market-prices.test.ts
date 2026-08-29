import { describe, expect, it } from 'vitest';
import { buildPriceCacheKey, clearPriceCache, getCachedPrices, setCachedPrices } from '../../src/ecosystems/evm/domains/market/price-cache';
import { getQuoteCacheTtlMs } from '../../src/ecosystems/evm/config/quote-lifetime';
import {
  formatPriceImpactMagnitudeBps,
  getPriceImpactLevel,
  getPriceImpactRiskCardTone,
  isHighPriceImpact,
  isSeverePriceImpact,
} from '../../src/ecosystems/evm/domains/market/price-impact';
import { calculateUsdValuation } from '../../src/ecosystems/evm/domains/market/usd-valuation';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';

const tokenIn: Token = {
  chainId: 1,
  address: '0x1111111111111111111111111111111111111111',
  symbol: 'A',
  name: 'A',
  decimals: 6,
};

const tokenOut: Token = {
  chainId: 1,
  address: '0x2222222222222222222222222222222222222222',
  symbol: 'B',
  name: 'B',
  decimals: 18,
};

describe('market prices', () => {
  it('calculates USD valuation and estimated quote impact', () => {
    const result = calculateUsdValuation({
      tokenIn,
      tokenOut,
      amountInUnits: '100000000',
      amountOutUnits: '90000000000000000000',
      prices: {
        [tokenIn.address.toLowerCase()]: 1,
        [tokenOut.address.toLowerCase()]: 1,
      },
    });

    expect(result.amountInUsd).toBe(100);
    expect(result.amountOutUsd).toBe(90);
    expect(result.estimatedValueShortfallUsd).toBe(10);
    expect(result.estimatedImpactBps).toBe(1000);
  });

  it('excludes a known directional token tax from estimated market price impact', () => {
    const result = calculateUsdValuation({
      tokenIn,
      tokenOut,
      amountInUnits: '100000000',
      amountOutUnits: '90000000000000000000',
      knownTransactionTaxBps: 1_000,
      prices: {
        [tokenIn.address.toLowerCase()]: 1,
        [tokenOut.address.toLowerCase()]: 1,
      },
    });

    expect(result.amountInUsd).toBe(100);
    expect(result.amountOutUsd).toBe(90);
    expect(result.estimatedValueShortfallUsd).toBe(0);
    expect(result.estimatedImpactBps).toBe(0);
  });

  it('keeps the remaining market loss after excluding known token tax', () => {
    const result = calculateUsdValuation({
      tokenIn,
      tokenOut,
      amountInUnits: '100000000',
      amountOutUnits: '81000000000000000000',
      knownTransactionTaxBps: 1_000,
      prices: {
        [tokenIn.address.toLowerCase()]: 1,
        [tokenOut.address.toLowerCase()]: 1,
      },
    });

    expect(result.estimatedValueShortfallUsd).toBeCloseTo(10);
    expect(result.estimatedImpactBps).toBe(1_000);
  });

  it('suppresses estimated impact while the displayed quote is not current', () => {
    const result = calculateUsdValuation({
      tokenIn,
      tokenOut,
      amountInUnits: '100000000',
      amountOutUnits: '1000000000000000000',
      calculateImpact: false,
      prices: {
        [tokenIn.address.toLowerCase()]: 1,
        [tokenOut.address.toLowerCase()]: 1,
      },
    });

    expect(result.amountInUsd).toBe(100);
    expect(result.amountOutUsd).toBe(1);
    expect(result.estimatedValueShortfallUsd).toBeUndefined();
    expect(result.estimatedImpactBps).toBeUndefined();
  });

  it('keeps input USD valuation when output quote is unavailable', () => {
    const result = calculateUsdValuation({
      tokenIn,
      tokenOut,
      amountInUnits: '25000000',
      prices: {
        [tokenIn.address.toLowerCase()]: 2,
        [tokenOut.address.toLowerCase()]: 1,
      },
    });

    expect(result.amountInUsd).toBe(50);
    expect(result.amountOutUsd).toBeUndefined();
    expect(result.estimatedValueShortfallUsd).toBeUndefined();
    expect(result.estimatedImpactBps).toBeUndefined();
  });

  it.each([
    [undefined, undefined, false],
    [999, 'medium', false],
    [1000, 'high', true],
  ] as const)(
    'treats %s bps as level %s with high-impact warning %s',
    (bps, level, warning) => {
      expect(getPriceImpactLevel(bps)).toBe(level);
      expect(isHighPriceImpact(bps)).toBe(warning);
    },
  );

  it.each([
    [4999, false],
    [5000, true],
    [10_000, true],
    [Number.POSITIVE_INFINITY, false],
  ] as const)('treats %s bps as severe price impact %s', (bps, severe) => {
    expect(isSeverePriceImpact(bps)).toBe(severe);
  });

  it.each([
    [undefined, undefined],
    [1000, undefined],
    [1001, 'warning'],
    [5000, 'warning'],
    [5001, 'danger'],
    [Number.POSITIVE_INFINITY, undefined],
  ] as const)('maps %s bps to risk-card tone %s', (bps, tone) => {
    expect(getPriceImpactRiskCardTone(bps)).toBe(tone);
  });

  it.each([
    [5000, '50%'],
    [5012, '50.12%'],
    [10_000, '100%'],
  ] as const)('formats %s bps as the CTA impact magnitude %s', (bps, text) => {
    expect(formatPriceImpactMagnitudeBps(bps)).toBe(text);
  });

  it('reuses cached token prices within the ttl', () => {
    clearPriceCache();
    const key = buildPriceCacheKey('eth', [tokenOut.address, tokenIn.address]);
    const prices = { [tokenIn.address.toLowerCase()]: 1 };
    const chainId = 56;
    const ttlMs = getQuoteCacheTtlMs(chainId);

    setCachedPrices(chainId, key, prices, 1000);

    expect(getCachedPrices(key, 1000 + ttlMs - 1)).toEqual(prices);
    expect(getCachedPrices(key, 1000 + ttlMs)).toBeUndefined();
  });
});
