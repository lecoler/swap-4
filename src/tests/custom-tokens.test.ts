import { beforeEach, describe, expect, it } from 'vitest';
import { getCustomTokens, mergeTokens, removeCustomToken, saveCustomToken } from '../tokens/custom-tokens';
import type { Token } from '../routefi/types';

const token: Token = {
  chainId: 56,
  address: '0x1111111111111111111111111111111111111111',
  name: 'Custom Token',
  symbol: 'CT',
  decimals: 18,
};

describe('custom token storage', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('saves and loads imported tokens by chain', () => {
    saveCustomToken(token);

    expect(getCustomTokens(56)).toEqual([{ ...token, imported: true }]);
    expect(getCustomTokens(1)).toEqual([]);
  });

  it('removes imported tokens', () => {
    saveCustomToken(token);
    removeCustomToken(56, token.address);

    expect(getCustomTokens(56)).toEqual([]);
  });

  it('does not duplicate backend tokens when merging', () => {
    const merged = mergeTokens([{ ...token, imported: false }], [{ ...token, imported: true }]);

    expect(merged).toHaveLength(1);
    expect(merged[0].imported).toBe(false);
  });
});
