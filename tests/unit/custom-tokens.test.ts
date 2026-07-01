import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearCustomTokens,
  getCustomTokens,
  mergeTokens,
  removeCustomToken,
  saveCustomToken,
} from '../../src/ecosystems/evm/domains/tokens/custom-tokens';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';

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

    expect(getCustomTokens(56)[0]).toMatchObject({ ...token, imported: true });
    expect(getCustomTokens(56)[0].importedAt).toBeTypeOf('number');
    expect(getCustomTokens(1)).toEqual([]);
  });

  it('uses the W storage namespace without reading legacy RouteFi custom token storage', () => {
    localStorage.setItem('routefi.customTokens.v1', JSON.stringify({ 56: [token] }));

    expect(getCustomTokens(56)).toEqual([]);

    saveCustomToken(token);

    expect(localStorage.getItem('w.customTokens.v1')).toContain('"CT"');
    expect(localStorage.getItem('routefi.customTokens.v1')).toContain('"CT"');
  });

  it('removes imported tokens', () => {
    saveCustomToken(token);
    removeCustomToken(56, token.address);

    expect(getCustomTokens(56)).toEqual([]);
  });

  it('does not duplicate base tokens when merging', () => {
    const merged = mergeTokens([{ ...token, imported: false }], [{ ...token, imported: true }]);

    expect(merged).toHaveLength(1);
    expect(merged[0].imported).toBe(false);
  });

  it('keeps the newest imported token first', () => {
    const older = saveCustomToken({ ...token, address: '0x2222222222222222222222222222222222222222', symbol: 'OLD' });
    const newer = saveCustomToken({ ...token, address: '0x3333333333333333333333333333333333333333', symbol: 'NEW' });

    expect(older).toHaveLength(1);
    expect(newer.map((item) => item.symbol)).toEqual(['NEW', 'OLD']);
  });

  it('clears imported tokens for a chain', () => {
    saveCustomToken(token);
    clearCustomTokens(56);

    expect(getCustomTokens(56)).toEqual([]);
  });
});
