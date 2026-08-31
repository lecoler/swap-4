import { describe, expect, it } from 'vitest';
import { formatUnits } from 'viem';
import { formatEvmTokenBalance } from '../../src/ecosystems/evm/domains/wallet/format-token-balance';

describe('EVM token balance format', () => {
  it('preserves a zero-decimal large balance without scientific notation or precision loss', () => {
    expect(formatEvmTokenBalance('39512331448026828847243')).toBe('39512331448026828847243');
  });

  it('rounds only the fraction of a large decimal balance', () => {
    expect(formatEvmTokenBalance('9007199254740993.1234567')).toBe('9007199254740993.123457');
    expect(formatEvmTokenBalance('999999999999999.1234567')).toBe('999999999999999.123457');
    expect(formatEvmTokenBalance('999999999999999999999.9999999')).toBe('1000000000000000000000');
  });

  it('formats ordinary values without converting them to Number', () => {
    expect(formatEvmTokenBalance('12.340000')).toBe('12.34');
    expect(formatEvmTokenBalance('0.9999999')).toBe('1');
    expect(formatEvmTokenBalance('0.0009999999')).toBe('0.001');
  });

  it('supports truncation for protected quote amounts', () => {
    expect(formatEvmTokenBalance('999999999999999.9999999', { rounding: 'truncate' }))
      .toBe('999999999999999.999999');
    expect(formatEvmTokenBalance(`0.${'0'.repeat(254)}1`, { rounding: 'truncate' })).toBe('0.0₂₅₄1');
  });

  it('keeps compact significant digits for very small balances', () => {
    expect(formatEvmTokenBalance('0.0000123456')).toBe('0.0₄123456');
    expect(formatEvmTokenBalance(`0.${'0'.repeat(254)}1`)).toBe('0.0₂₅₄1');
  });

  it.each([
    [0, 39512331448026828847243n, '39512331448026828847243'],
    [1, 123n, '12.3'],
    [6, 1234567n, '1.234567'],
    [18, 1234567890123456789n, '1.234568'],
    [36, 1n, '0.0₃₅1'],
    [77, 1n, '0.0₇₆1'],
    [255, 1n, '0.0₂₅₄1'],
  ])('supports decimals=%i from viem formatUnits', (decimals, raw, expected) => {
    expect(formatEvmTokenBalance(formatUnits(raw, decimals))).toBe(expected);
  });

  it('normalizes zero and rejects values outside the formatUnits decimal shape', () => {
    expect(formatEvmTokenBalance(`0.${'0'.repeat(255)}`)).toBe('0');
    expect(formatEvmTokenBalance('')).toBe('');
    expect(formatEvmTokenBalance('1e+21')).toBeUndefined();
  });
});
