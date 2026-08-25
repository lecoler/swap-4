import { describe, expect, it } from 'vitest';
import {
  calculateV3AutoAmounts,
  calculateV3AutoAmountsFromUsdBudget,
} from '../../src/ecosystems/evm/features/liquidity/math/v3-auto-amounts';
import {
  getAmountsForLiquidity,
  getBurnAmountsWithSlippage,
  getFullRangeTicks,
  getSqrtRatioAtTick,
  maxLiquidityForAmounts,
  priceToUsableTick,
  tickToHumanPrice,
  Q96,
} from '../../src/ecosystems/evm/features/liquidity/math/ticks';

describe('liquidity tick helpers', () => {
  it('keeps full-range ticks aligned to tick spacing', () => {
    expect(getFullRangeTicks(50)).toEqual({ tickLower: -887250, tickUpper: 887250 });
    expect(getFullRangeTicks(60)).toEqual({ tickLower: -887220, tickUpper: 887220 });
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

  it('converts ticks back to human token1-per-token0 prices', () => {
    expect(tickToHumanPrice({ tick: 0, token0Decimals: 18, token1Decimals: 18 })).toBe(1);
    const tick = priceToUsableTick({
      priceToken1PerToken0: '500',
      token0Decimals: 18,
      token1Decimals: 18,
      tickSpacing: 1,
      direction: 'down',
    });

    expect(tickToHumanPrice({ tick, token0Decimals: 18, token1Decimals: 18 })).toBeGreaterThan(499);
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

  it('derives V3 burn minimums from the unfavorable price boundary for each token', () => {
    const current = getAmountsForLiquidity({
      sqrtRatioCurrentX96: Q96,
      tickLower: -600,
      tickUpper: 600,
      liquidity: 1_000_000_000n,
    });
    const minimums = getBurnAmountsWithSlippage({
      sqrtRatioCurrentX96: Q96,
      tickLower: -600,
      tickUpper: 600,
      liquidity: 1_000_000_000n,
      slippageBps: 100,
    });

    expect(minimums.amount0).toBeGreaterThan(0n);
    expect(minimums.amount1).toBeGreaterThan(0n);
    expect(minimums.amount0).toBeLessThan(current.amount0);
    expect(minimums.amount1).toBeLessThan(current.amount1);
  });

  it('splits a USD budget into both V3 tokens when current price is inside the range', () => {
    const result = calculateV3AutoAmountsFromUsdBudget({
      usdBudget: '100',
      tickCurrent: 0,
      tickLower: -100,
      tickUpper: 100,
      token0PriceUsd: 1,
      token1PriceUsd: 1,
      token0Decimals: 18,
      token1Decimals: 18,
    });

    expect(result?.amount0).toBeGreaterThan(0);
    expect(result?.amount1).toBeGreaterThan(0);
    expect((result?.amount0Usd ?? 0) + (result?.amount1Usd ?? 0)).toBeCloseTo(100, 6);
  });

  it('uses one side only when the current V3 price is outside the selected range', () => {
    const below = calculateV3AutoAmountsFromUsdBudget({
      usdBudget: '100',
      tickCurrent: -200,
      tickLower: -100,
      tickUpper: 100,
      token0PriceUsd: 1,
      token1PriceUsd: 1,
      token0Decimals: 18,
      token1Decimals: 18,
    });
    const above = calculateV3AutoAmountsFromUsdBudget({
      usdBudget: '100',
      tickCurrent: 200,
      tickLower: -100,
      tickUpper: 100,
      token0PriceUsd: 1,
      token1PriceUsd: 1,
      token0Decimals: 18,
      token1Decimals: 18,
    });

    expect(below?.amount0).toBeCloseTo(100, 6);
    expect(below?.amount1).toBe(0);
    expect(above?.amount0).toBe(0);
    expect(above?.amount1).toBeCloseTo(100, 6);
  });

  it('derives the other token and total budget from either V3 token amount', () => {
    const fromToken0 = calculateV3AutoAmounts({
      source: 'token0',
      value: '25',
      tickCurrent: 0,
      tickLower: -100,
      tickUpper: 100,
      token0PriceUsd: 2,
      token1PriceUsd: 1,
      token0Decimals: 18,
      token1Decimals: 18,
    });
    const fromToken1 = calculateV3AutoAmounts({
      source: 'token1',
      value: '25',
      tickCurrent: 0,
      tickLower: -100,
      tickUpper: 100,
      token0PriceUsd: 2,
      token1PriceUsd: 1,
      token0Decimals: 18,
      token1Decimals: 18,
    });

    expect(fromToken0?.amount0).toBeCloseTo(25, 6);
    expect(fromToken0?.amount1).toBeGreaterThan(0);
    expect(fromToken0?.totalUsd).toBeCloseTo((fromToken0?.amount0Usd ?? 0) + (fromToken0?.amount1Usd ?? 0), 6);
    expect(fromToken1?.amount1).toBeCloseTo(25, 6);
    expect(fromToken1?.amount0).toBeGreaterThan(0);
    expect(fromToken1?.totalUsd).toBeCloseTo((fromToken1?.amount0Usd ?? 0) + (fromToken1?.amount1Usd ?? 0), 6);
  });

  it('derives the other V3 token amount without USD prices', () => {
    const result = calculateV3AutoAmounts({
      source: 'token0',
      value: '25',
      tickCurrent: 0,
      tickLower: -100,
      tickUpper: 100,
      token0PriceUsd: undefined,
      token1PriceUsd: undefined,
      token0Decimals: 18,
      token1Decimals: 18,
    });

    expect(result?.amount0).toBeCloseTo(25, 6);
    expect(result?.amount1).toBeGreaterThan(0);
    expect(result?.totalUsd).toBeUndefined();
  });
});
