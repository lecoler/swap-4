import { describe, expect, it } from 'vitest';
import { BIN_LIQUIDITY_PRECISION, buildBinLiquidityDistribution } from '../liquidity/math/bin-liquidity';

describe('Bin liquidity distribution helpers', () => {
  it('builds balanced bin ids and distributions around the active id', () => {
    const result = buildBinLiquidityDistribution({
      activeId: 100n,
      binCountX: 2,
      binCountY: 2,
    });

    expect(result.ids).toEqual([99n, 100n, 101n]);
    expect(result.deltaIds).toEqual([-1n, 0n, 1n]);
    expect(result.distributionX).toEqual([0n, BIN_LIQUIDITY_PRECISION / 2n, BIN_LIQUIDITY_PRECISION / 2n]);
    expect(result.distributionY).toEqual([BIN_LIQUIDITY_PRECISION / 2n, BIN_LIQUIDITY_PRECISION / 2n, 0n]);
  });

  it('supports one-sided X distribution', () => {
    const result = buildBinLiquidityDistribution({
      activeId: 100n,
      binCountX: 3,
      binCountY: 0,
    });

    expect(result.ids).toEqual([100n, 101n, 102n]);
    expect(result.deltaIds).toEqual([0n, 1n, 2n]);
    expect(result.distributionX).toEqual([
      BIN_LIQUIDITY_PRECISION / 3n,
      BIN_LIQUIDITY_PRECISION / 3n,
      BIN_LIQUIDITY_PRECISION / 3n,
    ]);
    expect(result.distributionY).toEqual([0n, 0n, 0n]);
  });

  it('supports one-sided Y distribution', () => {
    const result = buildBinLiquidityDistribution({
      activeId: 100n,
      binCountX: 0,
      binCountY: 3,
    });

    expect(result.ids).toEqual([98n, 99n, 100n]);
    expect(result.deltaIds).toEqual([-2n, -1n, 0n]);
    expect(result.distributionX).toEqual([0n, 0n, 0n]);
    expect(result.distributionY).toEqual([
      BIN_LIQUIDITY_PRECISION / 3n,
      BIN_LIQUIDITY_PRECISION / 3n,
      BIN_LIQUIDITY_PRECISION / 3n,
    ]);
  });

  it('rejects empty or invalid bin ranges', () => {
    expect(() => buildBinLiquidityDistribution({ activeId: 100n, binCountX: 0, binCountY: 0 })).toThrow(
      'At least one bin',
    );
    expect(() => buildBinLiquidityDistribution({ activeId: 100n, binCountX: -1, binCountY: 1 })).toThrow(
      'must not be negative',
    );
  });
});
