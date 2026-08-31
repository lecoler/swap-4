import { describe, expect, it, beforeEach } from 'vitest';
import {
  clearTokenMetadataCache,
  getCachedTokenMetadata,
  setCachedTokenMetadata,
  setCachedTokenMetadataBatch,
  TOKEN_METADATA_MAX_ENTRIES_PER_CHAIN,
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
      'w.tokenMetadata.v2:56',
      JSON.stringify({ schemaVersion: 2, chainId: 56, items: { [address]: { symbol: 'W', decimals: 18, updatedAt: 1000 } } }),
    );

    expect(getCachedTokenMetadata(56, address.toUpperCase(), 1000, localStorage)?.symbol).toBe('W');
  });

  it('accepts the ERC-20 uint8 decimals range and rejects corrupted cache values', () => {
    localStorage.setItem(
      'w.tokenMetadata.v2:56',
      JSON.stringify({ schemaVersion: 2, chainId: 56, items: {
        [address]: { symbol: 'MAX', decimals: 255, updatedAt: 1000 },
        ['0x3333333333333333333333333333333333333333']: { symbol: 'BAD', decimals: 256, updatedAt: 1000 },
      } }),
    );

    expect(getCachedTokenMetadata(56, address, 1000, localStorage)?.decimals).toBe(255);
    expect(getCachedTokenMetadata(56, '0x3333333333333333333333333333333333333333', 1000, localStorage)).toBeUndefined();

    clearTokenMetadataCache(localStorage);
    setCachedTokenMetadata({ chainId: 56, address, symbol: 'BAD', decimals: 256, updatedAt: 1000 }, localStorage);
    expect(getCachedTokenMetadata(56, address, 1000, localStorage)).toBeUndefined();
  });

  it('ignores expired metadata', () => {
    setCachedTokenMetadata({ chainId: 56, address, symbol: 'W', decimals: 18, updatedAt: 1000 }, localStorage);

    expect(getCachedTokenMetadata(56, address, 1000 + TOKEN_METADATA_TTL_MS + 1, localStorage)).toBeUndefined();
  });

  it('stores one bounded aggregate record per chain', () => {
    const metadata = Array.from({ length: TOKEN_METADATA_MAX_ENTRIES_PER_CHAIN + 1 }, (_, index) => ({
      chainId: 56,
      address: `0x${(index + 1).toString(16).padStart(40, '0')}` as const,
      symbol: `T${index}`,
      updatedAt: 1000 + index,
    }));

    setCachedTokenMetadataBatch(metadata, localStorage);

    const stored = JSON.parse(localStorage.getItem('w.tokenMetadata.v2:56') ?? '{}') as { items?: Record<string, unknown> };
    expect(Object.keys(stored.items ?? {})).toHaveLength(TOKEN_METADATA_MAX_ENTRIES_PER_CHAIN);
    expect(localStorage.length).toBe(1);
    expect(stored.items?.[metadata[0].address]).toBeUndefined();
  });
});
