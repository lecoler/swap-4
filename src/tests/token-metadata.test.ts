import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Token } from '../routefi/types';
import { clearTokenMetadataCache } from '../tokens/token-metadata-cache';
import { resolveTokenMetadata, resolveTokenMetadataBatch } from '../tokens/token-metadata';

const known: Token = {
  chainId: 56,
  address: '0x55d398326f99059ff775485246999027b3197955',
  symbol: 'USDT',
  name: 'Tether USD',
  decimals: 18,
};

const unknown = '0x2222222222222222222222222222222222222222' as const;

describe('resolve token metadata', () => {
  beforeEach(() => {
    clearTokenMetadataCache(localStorage);
  });

  it('returns known token without reading chain', async () => {
    const reader = vi.fn();

    await expect(resolveTokenMetadata(56, known.address, { knownTokens: [known], reader })).resolves.toBe(known);
    expect(reader).not.toHaveBeenCalled();
  });

  it('reads unknown token and writes cache', async () => {
    const ownerAddress = '0x5c952063c7fc8610ffdb798152d69f0b9550762b' as const;
    const reader = vi.fn(async () => ({
      chainId: 56,
      address: unknown,
      symbol: 'NEW',
      name: 'New Token',
      decimals: 18,
      ownerAddress,
    }));

    const token = await resolveTokenMetadata(56, unknown, { reader, storage: localStorage, now: 1000 });
    const cached = await resolveTokenMetadata(56, unknown, {
      reader: vi.fn(),
      storage: localStorage,
      now: 1000,
    });

    expect(token.symbol).toBe('NEW');
    expect(token.ownerAddress).toBe(ownerAddress);
    expect(cached.symbol).toBe('NEW');
    expect(cached.ownerAddress).toBe(ownerAddress);
  });

  it('uses one batch call and falls back per unresolved address', async () => {
    const ownerAddress = '0xe2ce6ab80874fa9fa2aae65d277dd6b8e65c9de0' as const;
    const batchReader = vi.fn(async () => ({
      [unknown]: { chainId: 56, address: unknown, symbol: 'NEW', decimals: 18, ownerAddress },
    }));
    const reader = vi.fn(async (_chainId: number, address: `0x${string}`) => ({
      chainId: 56,
      address,
      symbol: 'FALLBACK',
      decimals: 18,
    }));

    const result = await resolveTokenMetadataBatch(56, [known.address, unknown, '0x3333333333333333333333333333333333333333'], {
      knownTokens: [known],
      batchReader,
      reader,
      storage: localStorage,
      now: 1000,
    });

    expect(result[known.address].symbol).toBe('USDT');
    expect(result[unknown].symbol).toBe('NEW');
    expect(result[unknown].ownerAddress).toBe(ownerAddress);
    expect(result['0x3333333333333333333333333333333333333333'].symbol).toBe('FALLBACK');
    expect(batchReader).toHaveBeenCalledOnce();
    expect(reader).toHaveBeenCalledOnce();
  });
});
