import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';
import { clearTokenMetadataCache } from '../../src/ecosystems/evm/domains/tokens/token-metadata-cache';
import { resolveTokenMetadata, resolveTokenMetadataBatch } from '../../src/ecosystems/evm/domains/tokens/token-metadata';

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
    const reader = vi.fn(async () => ({
      chainId: 56,
      address: unknown,
      symbol: 'NEW',
      name: 'New Token',
      decimals: 18,
    }));

    const token = await resolveTokenMetadata(56, unknown, { reader, storage: localStorage, now: 1000 });
    const cached = await resolveTokenMetadata(56, unknown, {
      reader: vi.fn(),
      storage: localStorage,
      now: 1000,
    });

    expect(token.symbol).toBe('NEW');
    expect(cached.symbol).toBe('NEW');
  });

  it('uses one batch call and falls back per unresolved address', async () => {
    const batchReader = vi.fn(async () => ({
      [unknown]: { chainId: 56, address: unknown, symbol: 'NEW', decimals: 18 },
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
    expect(result['0x3333333333333333333333333333333333333333'].symbol).toBe('FALLBACK');
    expect(batchReader).toHaveBeenCalledOnce();
    expect(reader).toHaveBeenCalledOnce();
  });
});
