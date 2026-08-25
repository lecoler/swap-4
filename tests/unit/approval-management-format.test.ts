import { describe, expect, it } from 'vitest';
import { formatCompactDecimalAmount } from '../../src/ecosystems/evm/features/approval-management/approval-management-format';

describe('approval management amount formatting', () => {
  it.each([
    ['999', '999'],
    ['2000', '2K'],
    ['2500', '2.5K'],
    ['10000000', '10M'],
    ['1250000000', '1.25B'],
    ['999000000000', '999B'],
    ['1000000000000', '1T'],
    ['1000000000000000', '1Q'],
    ['1234567890123456789', '1.23e18'],
  ])('formats %s as %s', (value, expected) => {
    expect(formatCompactDecimalAmount(value)).toBe(expected);
  });

  it('keeps sub-unit values readable', () => {
    expect(formatCompactDecimalAmount('0.00000125')).toBe('0.00000125');
  });

  it('keeps long fractional allowances complete instead of replacing digits with an ellipsis', () => {
    expect(formatCompactDecimalAmount('3.475293792001500001')).toBe('3.475293792001500001');
  });
});
