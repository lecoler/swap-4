import { describe, expect, it } from 'vitest';
import { compactAddress, compactWalletAddress, isHexAddress } from '../../src/ecosystems/evm/domains/tokens/address-format';

describe('address format', () => {
  it('keeps the first 6 and last 8 characters by default', () => {
    expect(compactAddress('0x55d398326f99059ff775485246999027b3197955')).toBe('0x55d3...b3197955');
  });

  it('returns short values unchanged', () => {
    expect(compactAddress('0x1234')).toBe('0x1234');
  });

  it('uses a shorter tail for wallet address display', () => {
    expect(compactWalletAddress('0x1111111111111111111111111111111111111111')).toBe('0x1111...1111');
  });

  it('validates plain 20-byte hex addresses without pulling runtime wallet libraries', () => {
    expect(isHexAddress('0x55d398326f99059ff775485246999027b3197955')).toBe(true);
    expect(isHexAddress('0x1234')).toBe(false);
    expect(isHexAddress('not-an-address')).toBe(false);
  });
});
