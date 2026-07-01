import { describe, expect, it } from 'vitest';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';
import { clearTokenBalanceCache, loadTokenBalances } from '../../src/ecosystems/evm/domains/wallet/token-balances';

function token(symbol: string, address: string): Token {
  return {
    chainId: 56,
    address: address as `0x${string}`,
    symbol,
    decimals: 18,
  };
}

describe('token balances', () => {
  it('loads uncached balances with a batch reader', async () => {
    clearTokenBalanceCache();
    const bnb = token('BNB', '0x0000000000000000000000000000000000000000');
    const usdt = token('USDT', '0x55d398326f99059ff775485246999027b3197955');
    let calls = 0;
    const batchReader = async () => {
      calls += 1;
      return {
        '56:0x0000000000000000000000000000000000000000': { raw: 1n, formatted: '1' },
        '56:0x55d398326f99059ff775485246999027b3197955': { raw: 2n, formatted: '2' },
      };
    };

    const balances = await loadTokenBalances('0x1111111111111111111111111111111111111111', [bnb, usdt], {
      batchReader,
    });

    expect(calls).toBe(1);
    expect(balances['56:0x0000000000000000000000000000000000000000'].formatted).toBe('1');
    expect(balances['56:0x55d398326f99059ff775485246999027b3197955'].formatted).toBe('2');
  });

  it('loads balances with cache reuse', async () => {
    clearTokenBalanceCache();
    const bnb = token('BNB', '0x0000000000000000000000000000000000000000');
    let calls = 0;
    const reader = async () => {
      calls += 1;
      return { raw: 10n, formatted: '10' };
    };

    await loadTokenBalances('0x1111111111111111111111111111111111111111', [bnb], { reader, now: 1000 });
    const cached = await loadTokenBalances('0x1111111111111111111111111111111111111111', [bnb], { reader, now: 2000 });

    expect(calls).toBe(1);
    expect(Object.values(cached)[0].formatted).toBe('10');
  });

  it('falls back to single balance reads when the batch reader fails', async () => {
    clearTokenBalanceCache();
    const bnb = token('BNB', '0x0000000000000000000000000000000000000000');
    const reader = async () => ({ raw: 3n, formatted: '3' });

    const balances = await loadTokenBalances('0x1111111111111111111111111111111111111111', [bnb], {
      batchReader: async () => {
        throw new Error('multicall failed');
      },
      reader,
    });

    expect(Object.values(balances)[0]).toEqual({ raw: 3n, formatted: '3' });
  });

  it('treats failed token balance reads as zero', async () => {
    clearTokenBalanceCache();
    const bnb = token('BNB', '0x0000000000000000000000000000000000000000');
    const balances = await loadTokenBalances('0x1111111111111111111111111111111111111111', [bnb], {
      reader: async () => {
        throw new Error('rpc failed');
      },
    });

    expect(Object.values(balances)[0]).toEqual({ raw: 0n, formatted: '0' });
  });
});
