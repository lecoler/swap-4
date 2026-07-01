import { describe, expect, it } from 'vitest';
import {
  V3_RECOMMENDED_RANGE_PERCENT,
  deriveToken1PerToken0PriceFromUsd,
  deriveV3CurrentTickFromPrice,
  getDefaultV3RangeMode,
  shouldUseCompactV3AddFlow,
} from '../../src/ecosystems/evm/features/liquidity/v3-simple-add-flow';

describe('v3-simple-add-flow', () => {
  it('uses a conservative recommended range for simple V3 adds', () => {
    expect(V3_RECOMMENDED_RANGE_PERCENT).toBe(50);
  });

  it('defaults to recommended only when a current pool price is available', () => {
    expect(getDefaultV3RangeMode({ canBuildV3Action: true, hasCurrentPrice: true })).toBe('recommended');
    expect(getDefaultV3RangeMode({ canBuildV3Action: true, hasCurrentPrice: false })).toBe('full');
    expect(getDefaultV3RangeMode({ canBuildV3Action: true, hasCurrentPrice: true, poolNeedsInitialization: true })).toBe('full');
  });

  it('enables the compact flow only for V3 add liquidity', () => {
    expect(shouldUseCompactV3AddFlow({ canBuildV3Action: true })).toBe(true);
    expect(shouldUseCompactV3AddFlow({ canBuildV3Action: false })).toBe(false);
  });

  it('derives V3 token1-per-token0 price from token USD prices', () => {
    expect(deriveToken1PerToken0PriceFromUsd({ token0PriceUsd: 1, token1PriceUsd: 600 })).toBeCloseTo(1 / 600, 12);
    expect(deriveToken1PerToken0PriceFromUsd({ token0PriceUsd: 600, token1PriceUsd: 1 })).toBe(600);
    expect(deriveToken1PerToken0PriceFromUsd({ token0PriceUsd: undefined, token1PriceUsd: 1 })).toBeUndefined();
    expect(deriveToken1PerToken0PriceFromUsd({ token0PriceUsd: 1, token1PriceUsd: 0 })).toBeUndefined();
  });

  it('derives a current tick from a market price for missing V3 pools', () => {
    expect(deriveV3CurrentTickFromPrice({ priceToken1PerToken0: 1, token0Decimals: 18, token1Decimals: 18 })).toBe(0);
    expect(deriveV3CurrentTickFromPrice({ priceToken1PerToken0: 1 / 600, token0Decimals: 18, token1Decimals: 18 })).toBeLessThan(0);
    expect(deriveV3CurrentTickFromPrice({ priceToken1PerToken0: undefined, token0Decimals: 18, token1Decimals: 18 })).toBeUndefined();
  });
});
