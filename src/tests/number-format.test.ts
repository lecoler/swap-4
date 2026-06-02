import { describe, expect, it } from 'vitest';
import { formatBalanceAmount, formatDisplayNumber } from '../format/number';

describe('number format', () => {
  it('trims normal balances to the requested precision', () => {
    expect(formatDisplayNumber('12.340000')).toBe('12.34');
    expect(formatDisplayNumber('1.23456789')).toBe('1.234568');
  });

  it('keeps readable sub-unit balances compact', () => {
    expect(formatBalanceAmount('0.123400000')).toBe('0.1234');
    expect(formatBalanceAmount('0.0000123456')).toBe('0.0₄12345');
  });

  it('handles zero, empty, and invalid values safely', () => {
    expect(formatBalanceAmount('0.0000')).toBe('0');
    expect(formatBalanceAmount('')).toBe('');
    expect(formatBalanceAmount('abc')).toBeUndefined();
    expect(formatBalanceAmount(undefined)).toBeUndefined();
  });
});
