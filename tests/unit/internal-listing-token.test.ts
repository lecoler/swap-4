import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';
import {
  mergeInternalListingTokens,
  resolveInternalListingToken,
} from '../../src/ecosystems/evm/domains/tokens/internal-listing-token';
import { clearTokenMetadataCache } from '../../src/ecosystems/evm/domains/tokens/token-metadata-cache';

const raisedTokenAddress = '0x02fca66c1d1afb4e2a7884261eb00f63598a7436' as const;
const listedToken: Token = {
  chainId: 56,
  address: raisedTokenAddress,
  symbol: 'NVDAB',
  name: 'NVIDIA xStock',
  decimals: 18,
};

describe('internal listing token', () => {
  beforeEach(() => {
    localStorage.clear();
    clearTokenMetadataCache();
  });

  it('prefers metadata from the merged token list', async () => {
    const reader = vi.fn();

    await expect(resolveInternalListingToken({
      chainId: 56,
      address: raisedTokenAddress,
      knownTokens: [listedToken],
      reader,
    })).resolves.toBe(listedToken);
    expect(reader).not.toHaveBeenCalled();
  });

  it('strictly resolves an unknown raised token and marks it as an internal listing', async () => {
    const token = await resolveInternalListingToken({
      chainId: 56,
      address: raisedTokenAddress,
      knownTokens: [],
      now: 1_000,
      reader: vi.fn(async () => ({
        chainId: 56,
        address: raisedTokenAddress,
        symbol: 'NVDAB',
        name: 'NVIDIA xStock',
        decimals: 18,
      })),
    });

    expect(token).toEqual({ ...listedToken, internalListing: true });
  });

  it('rejects unknown raised tokens without verified decimals', async () => {
    await expect(resolveInternalListingToken({
      chainId: 56,
      address: raisedTokenAddress,
      knownTokens: [],
      reader: vi.fn(async () => ({
        chainId: 56,
        address: raisedTokenAddress,
        symbol: 'NVDAB',
      })),
    })).rejects.toThrow('INVALID_INTERNAL_RAISED_TOKEN_METADATA');
  });

  it('lets the formal list override a temporary internal listing', () => {
    const temporary = { ...listedToken, symbol: 'TEMP', internalListing: true };
    const other = {
      ...temporary,
      address: '0x1111111111111111111111111111111111111111' as const,
      symbol: 'OTHER',
    };

    expect(mergeInternalListingTokens([listedToken], [temporary, other])).toEqual([
      listedToken,
      other,
    ]);
  });
});
