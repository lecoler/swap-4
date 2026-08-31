import { describe, expect, it } from 'vitest';
import { formatEvmTokenBalance } from '../../src/ecosystems/evm/domains/wallet/format-token-balance';

describe('EVM token balance format', () => {
  it('preserves a zero-decimal large balance without scientific notation or precision loss', () => {
    expect(formatEvmTokenBalance('39512331448026828847243')).toBe('39512331448026828847243');
  });

  it('rounds only the fraction of a large decimal balance', () => {
    expect(formatEvmTokenBalance('9007199254740993.1234567')).toBe('9007199254740993.123457');
    expect(formatEvmTokenBalance('999999999999999999999.9999999')).toBe('1000000000000000000000');
  });

  it('keeps the shared compact display for ordinary and sub-unit balances', () => {
    expect(formatEvmTokenBalance('12.340000')).toBe('12.34');
    expect(formatEvmTokenBalance('0.0000123456')).toBe('0.0₄123456');
  });
});
