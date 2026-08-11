import { describe, expect, it } from 'vitest';
import { computeExactInputAmountOutMin } from '../../src/ecosystems/evm/domains/quotes/exact-input-min-receive';

describe('computeExactInputAmountOutMin', () => {
  it('uses integer floor rounding with the displayed slippage only', () => {
    expect(computeExactInputAmountOutMin(1_000n, 100)).toBe(990n);
    expect(computeExactInputAmountOutMin(1_001n, 100)).toBe(990n);
    expect(computeExactInputAmountOutMin(300_000_000_000_000_000_000n, 75)).toBe(
      297_750_000_000_000_000_000n,
    );
  });

  it('rejects invalid amounts and slippage instead of weakening protection', () => {
    expect(() => computeExactInputAmountOutMin(0n, 100)).toThrow('EXACT_INPUT_AMOUNT_OUT_INVALID');
    expect(() => computeExactInputAmountOutMin(1_000n, -1)).toThrow('EXACT_INPUT_SLIPPAGE_OUT_OF_RANGE');
    expect(() => computeExactInputAmountOutMin(1_000n, 10_000)).toThrow('EXACT_INPUT_SLIPPAGE_OUT_OF_RANGE');
    expect(() => computeExactInputAmountOutMin(1n, 1)).toThrow('EXACT_INPUT_AMOUNT_OUT_MIN_INVALID');
  });
});
