import { describe, expect, it } from 'vitest';
import type { Token } from '../routefi/types';
import { clearTokenBalanceCache, loadTokenBalances } from '../wallet/token-balances';

function token(symbol: string, address: string): Token {
  return {
    chainId: 56,
    address: address as `0x${string}`,
    symbol,
    decimals: 18,
  };
}

describe('token balances', () => {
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
