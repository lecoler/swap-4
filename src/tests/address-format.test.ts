import { describe, expect, it } from 'vitest';
import { compactAddress } from '../tokens/address-format';

describe('address format', () => {
  it('keeps the first and last 6 characters by default', () => {
    expect(compactAddress('0x55d398326f99059ff775485246999027b3197955')).toBe('0x55d3...197955');
  });

  it('returns short values unchanged', () => {
    expect(compactAddress('0x1234')).toBe('0x1234');
  });
});
