import { describe, expect, it } from 'vitest';
import { formatCompactDecimalAmount } from '../../src/ecosystems/evm/features/approval-management/approval-management-format';

describe('approval management amount formatting', () => {
  it.each([
    ['999', '999'],
    ['2000', '2千'],
    ['2500', '2.5千'],
    ['10000000', '10百万'],
    ['1250000000', '1.25十亿'],
    ['999000000000', '999十亿'],
    ['1000000000000', '1万亿'],
    ['1000000000000000', '1千万亿'],
    ['1234567890123456789', '1.23×10^18'],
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
