import { describe, expect, it, vi } from 'vitest';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';
import { tokenKey } from '../../src/ecosystems/evm/domains/tokens/token-selector-model';
import {
  clearTokenBalanceCache,
  beginTokenBalanceCacheUpdate,
  setCachedTokenBalance,
  getTokenBalanceSnapshot,
  loadTokenBalances,
  TOKEN_BALANCE_FRESH_MS,
} from '../../src/ecosystems/evm/domains/wallet/token-balances';

function token(symbol: string, address: string): Token {
  return {
    chainId: 56,
    address: address as `0x${string}`,
    symbol,
    decimals: 18,
  };
}

describe('token balances', () => {
  it('does not let a delayed aggregate result overwrite a newer balance', () => {
    clearTokenBalanceCache();
    const value = token('T', '0x1111111111111111111111111111111111111111');
    const owner = '0x2222222222222222222222222222222222222222';
    const publish = beginTokenBalanceCacheUpdate(owner, [value]);
    setCachedTokenBalance(owner, value, { raw: 20n, formatted: '20' });
    publish({ [tokenKey(value)]: { raw: 10n, formatted: '10' } });
    expect(getTokenBalanceSnapshot(owner, [value]).balances[tokenKey(value)].raw).toBe(20n);
  });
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

  it('reuses balances during the 60 second fresh window', async () => {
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

  it('refreshes balances after the 60 second fresh window', async () => {
    clearTokenBalanceCache();
    const bnb = token('BNB', '0x0000000000000000000000000000000000000000');
    const reader = vi
      .fn()
      .mockResolvedValueOnce({ raw: 10n, formatted: '10' })
      .mockResolvedValueOnce({ raw: 20n, formatted: '20' });

    await loadTokenBalances('0x1111111111111111111111111111111111111111', [bnb], { reader, now: 1_000 });
    const refreshed = await loadTokenBalances('0x1111111111111111111111111111111111111111', [bnb], {
      reader,
      now: 1_000 + TOKEN_BALANCE_FRESH_MS,
    });

    expect(reader).toHaveBeenCalledTimes(2);
    expect(refreshed[tokenKey(bnb)].formatted).toBe('20');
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

  it('keeps failed token balance reads unknown instead of treating them as zero', async () => {
    clearTokenBalanceCache();
    const bnb = token('BNB', '0x0000000000000000000000000000000000000000');
    const balances = await loadTokenBalances('0x1111111111111111111111111111111111111111', [bnb], {
      reader: async () => {
        throw new Error('rpc failed');
      },
    });

    expect(balances).toEqual({});
    expect(getTokenBalanceSnapshot('0x1111111111111111111111111111111111111111', [bnb]).states['56:0x0000000000000000000000000000000000000000']).toBe('error');
  });

  it('deduplicates overlapping in-flight balance reads', async () => {
    clearTokenBalanceCache();
    const bnb = token('BNB', '0x0000000000000000000000000000000000000000');
    let resolve!: (value: { raw: bigint; formatted: string }) => void;
    const reader = vi.fn(() => new Promise<{ raw: bigint; formatted: string }>((nextResolve) => {
      resolve = nextResolve;
    }));

    const first = loadTokenBalances('0x1111111111111111111111111111111111111111', [bnb], { reader });
    const second = loadTokenBalances('0x1111111111111111111111111111111111111111', [bnb], { reader });
    resolve({ raw: 7n, formatted: '7' });

    const [firstResult, secondResult] = await Promise.all([first, second]);
    expect(reader).toHaveBeenCalledOnce();
    expect(firstResult['56:0x0000000000000000000000000000000000000000']).toEqual({ raw: 7n, formatted: '7' });
    expect(secondResult['56:0x0000000000000000000000000000000000000000']).toEqual({ raw: 7n, formatted: '7' });
  });

  it('bypasses a fresh cached balance when force is enabled', async () => {
    clearTokenBalanceCache();
    const bnb = token('BNB', '0x0000000000000000000000000000000000000000');
    const reader = vi
      .fn()
      .mockResolvedValueOnce({ raw: 1n, formatted: '1' })
      .mockResolvedValueOnce({ raw: 2n, formatted: '2' });

    await loadTokenBalances('0x1111111111111111111111111111111111111111', [bnb], { reader, now: 1_000 });
    const forced = await loadTokenBalances('0x1111111111111111111111111111111111111111', [bnb], {
      reader,
      now: 2_000,
      force: true,
    });

    expect(reader).toHaveBeenCalledTimes(2);
    expect(forced['56:0x0000000000000000000000000000000000000000']).toEqual({ raw: 2n, formatted: '2' });
  });

  it('keeps the previous value stale when a forced refresh fails', async () => {
    clearTokenBalanceCache();
    const bnb = token('BNB', '0x0000000000000000000000000000000000000000');
    await loadTokenBalances('0x1111111111111111111111111111111111111111', [bnb], {
      reader: async () => ({ raw: 1n, formatted: '1' }),
      now: 1_000,
    });

    await loadTokenBalances('0x1111111111111111111111111111111111111111', [bnb], {
      reader: async () => {
        throw new Error('rpc failed');
      },
      now: 2_000,
      force: true,
    });
    const snapshot = getTokenBalanceSnapshot('0x1111111111111111111111111111111111111111', [bnb], 2_000);

    expect(snapshot.balances[tokenKey(bnb)]).toEqual({ raw: 1n, formatted: '1' });
    expect(snapshot.states[tokenKey(bnb)]).toBe('stale');
  });
});
