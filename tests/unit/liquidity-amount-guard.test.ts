import { describe, expect, it } from 'vitest';
import { isAmountGreaterThanBalance } from '../../src/ecosystems/evm/features/liquidity/amount-guard';

describe('liquidity amount guard', () => {
  it('detects insufficient balance using token smallest units', () => {
    expect(isAmountGreaterThanBalance('1', '0.5', 18)).toBe(true);
    expect(isAmountGreaterThanBalance('0.5', '0.5', 18)).toBe(false);
    expect(isAmountGreaterThanBalance('0.000000000000000001', '0', 18)).toBe(true);
  });

  it('ignores empty, unavailable, or invalid intermediate values', () => {
    expect(isAmountGreaterThanBalance('', '0.5', 18)).toBe(false);
    expect(isAmountGreaterThanBalance('1', undefined, 18)).toBe(false);
    expect(isAmountGreaterThanBalance('0.0.1', '1', 18)).toBe(false);
  });
});
