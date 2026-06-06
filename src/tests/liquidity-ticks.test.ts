import { describe, expect, it } from 'vitest';
import { getFullRangeTicks, getSqrtRatioAtTick, maxLiquidityForAmounts, priceToUsableTick, Q96 } from '../liquidity/math/ticks';

describe('liquidity tick helpers', () => {
  it('keeps full-range ticks aligned to tick spacing', () => {
    expect(getFullRangeTicks(50)).toEqual({ tickLower: -887250, tickUpper: 887250 });
  });

  it('converts a token1-per-token0 price to aligned V3 ticks', () => {
    const tickLower = priceToUsableTick({
      priceToken1PerToken0: '500',
      token0Decimals: 18,
      token1Decimals: 18,
      tickSpacing: 50,
      direction: 'down',
    });
    const tickUpper = priceToUsableTick({
      priceToken1PerToken0: '800',
      token0Decimals: 18,
      token1Decimals: 18,
      tickSpacing: 50,
      direction: 'up',
    });

    expect(tickLower % 50).toBe(0);
    expect(tickUpper % 50).toBe(0);
    expect(tickLower).toBeLessThan(tickUpper);
  });

  it('adjusts for token decimals before converting price', () => {
    const sixDecimalQuoteTick = priceToUsableTick({
      priceToken1PerToken0: '3000',
      token0Decimals: 18,
      token1Decimals: 6,
      tickSpacing: 10,
      direction: 'down',
    });
    const eighteenDecimalQuoteTick = priceToUsableTick({
      priceToken1PerToken0: '3000',
      token0Decimals: 18,
      token1Decimals: 18,
      tickSpacing: 10,
      direction: 'down',
    });

    expect(sixDecimalQuoteTick).toBeLessThan(eighteenDecimalQuoteTick);
  });

  it('rejects invalid price values', () => {
    expect(() =>
      priceToUsableTick({
        priceToken1PerToken0: '0',
        token0Decimals: 18,
        token1Decimals: 18,
        tickSpacing: 50,
        direction: 'down',
      }),
    ).toThrow('greater than 0');
  });

  it('computes sqrt ratio at known tick boundaries', () => {
    expect(getSqrtRatioAtTick(0)).toBe(Q96);
    expect(getSqrtRatioAtTick(-887272)).toBe(4295128739n);
    expect(getSqrtRatioAtTick(887272)).toBe(1461446703485210103287273052203988822378723970342n);
  });

  it('uses token0 only when current CL price is below the range', () => {
    const liquidity = maxLiquidityForAmounts({
      sqrtRatioCurrentX96: getSqrtRatioAtTick(-200),
      sqrtRatioAX96: getSqrtRatioAtTick(-100),
      sqrtRatioBX96: getSqrtRatioAtTick(100),
      amount0: 1_000_000n,
      amount1: 0n,
    });

    expect(liquidity).toBeGreaterThan(0n);
  });

  it('uses token1 only when current CL price is above the range', () => {
    const liquidity = maxLiquidityForAmounts({
      sqrtRatioCurrentX96: getSqrtRatioAtTick(200),
      sqrtRatioAX96: getSqrtRatioAtTick(-100),
      sqrtRatioBX96: getSqrtRatioAtTick(100),
      amount0: 0n,
      amount1: 1_000_000n,
    });

    expect(liquidity).toBeGreaterThan(0n);
  });

  it('uses the limiting side when current CL price is inside the range', () => {
    const balanced = maxLiquidityForAmounts({
      sqrtRatioCurrentX96: getSqrtRatioAtTick(0),
      sqrtRatioAX96: getSqrtRatioAtTick(-100),
      sqrtRatioBX96: getSqrtRatioAtTick(100),
      amount0: 1_000_000n,
      amount1: 1_000_000n,
    });
    const token0Limited = maxLiquidityForAmounts({
      sqrtRatioCurrentX96: getSqrtRatioAtTick(0),
      sqrtRatioAX96: getSqrtRatioAtTick(-100),
      sqrtRatioBX96: getSqrtRatioAtTick(100),
      amount0: 1n,
      amount1: 1_000_000n,
    });

    expect(balanced).toBeGreaterThan(token0Limited);
  });
});
