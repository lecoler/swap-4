import { describe, expect, it, beforeEach } from 'vitest';
import {
  clearTokenMetadataCache,
  getCachedTokenMetadata,
  setCachedTokenMetadata,
  TOKEN_METADATA_TTL_MS,
} from '../../src/ecosystems/evm/domains/tokens/token-metadata-cache';

const address = '0x2222222222222222222222222222222222222222' as const;

describe('token metadata cache', () => {
  beforeEach(() => {
    clearTokenMetadataCache(localStorage);
  });

  it('hits cached metadata by chain id and address', () => {
    setCachedTokenMetadata(
      {
        chainId: 56,
        address,
        symbol: 'W',
        decimals: 18,
        updatedAt: 1000,
      },
      localStorage,
    );

    expect(getCachedTokenMetadata(56, address, 1000, localStorage)?.symbol).toBe('W');
  });

  it('restores metadata from localStorage after memory cache is cleared', () => {
    setCachedTokenMetadata({ chainId: 56, address, symbol: 'W', decimals: 18, updatedAt: 1000 }, localStorage);
    clearTokenMetadataCache();

    localStorage.setItem(
      'w.tokenMetadata.v1:56:0x2222222222222222222222222222222222222222',
      JSON.stringify({ chainId: 56, address, symbol: 'W', decimals: 18, updatedAt: 1000 }),
    );

    expect(getCachedTokenMetadata(56, address.toUpperCase(), 1000, localStorage)?.symbol).toBe('W');
  });

  it('ignores expired metadata', () => {
    setCachedTokenMetadata({ chainId: 56, address, symbol: 'W', decimals: 18, updatedAt: 1000 }, localStorage);

    expect(getCachedTokenMetadata(56, address, 1000 + TOKEN_METADATA_TTL_MS + 1, localStorage)).toBeUndefined();
  });
});
