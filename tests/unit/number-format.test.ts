import { describe, expect, it } from 'vitest';
import { formatBalanceAmount, formatDisplayNumber, formatUsdAmount } from '../../src/shared/format/number';

describe('number format', () => {
  it('trims normal balances to the requested precision', () => {
    expect(formatDisplayNumber('12.340000')).toBe('12.34');
    expect(formatDisplayNumber('1.23456789')).toBe('1.234568');
  });

  it('keeps readable sub-unit balances compact', () => {
    expect(formatBalanceAmount('0.123400000')).toBe('0.1234');
    expect(formatBalanceAmount('0.0000123456')).toBe('0.0₄123456');
    expect(formatDisplayNumber(1.0894694386599816e-26)).toBe('0.0₂₅108946');
    expect(formatDisplayNumber(1e-76)).toBe('0.0₇₅1');
  });

  it('handles zero, empty, and invalid values safely', () => {
    expect(formatBalanceAmount('0.0000')).toBe('0');
    expect(formatBalanceAmount('')).toBe('');
    expect(formatBalanceAmount('abc')).toBeUndefined();
    expect(formatBalanceAmount(undefined)).toBeUndefined();
  });

  it('formats USD values through the shared display number formatter', () => {
    expect(formatUsdAmount(1234567.8)).toBe('$1234567.8');
    expect(formatUsdAmount(12)).toBe('$12');
    expect(formatUsdAmount(0.0000123456)).toBe('$0.0₄123456');
    expect(formatUsdAmount(0.000000000417714236333214)).toBe('$0.0₉417714');
    expect(formatUsdAmount(undefined)).toBe('--');
    expect(formatUsdAmount(Number.NaN)).toBe('--');
  });
});
