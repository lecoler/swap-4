import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';

const balanceMocks = vi.hoisted(() => ({
  load: vi.fn(async (
    _owner: `0x${string}`,
    _tokens: Token[],
    _options?: { force?: boolean },
  ) => ({})),
  snapshot: vi.fn((_owner: string, tokens: Token[]) => ({
    balances: {},
    states: Object.fromEntries(tokens.map((token) => [`${token.chainId}:${token.address.toLowerCase()}`, 'missing'])),
  })),
}));

vi.mock('../../src/ecosystems/evm/domains/wallet/token-balances', () => ({
  getTokenBalanceSnapshot: balanceMocks.snapshot,
  loadTokenBalances: balanceMocks.load,
}));

import {
  prefetchTokenListBalances,
  prioritizeTokenBalanceTokens,
} from '../../src/ecosystems/evm/domains/wallet/token-list-balance-prefetch-runtime';

function createToken(index: number, options: Partial<Token> = {}): Token {
  return {
    chainId: 999,
    address: `0x${index.toString(16).padStart(40, '0')}`,
    symbol: `T${index}`,
    decimals: 18,
    ...options,
  };
}

describe('token list balance prefetch', () => {
  beforeEach(() => {
    balanceMocks.load.mockClear();
    balanceMocks.snapshot.mockClear();
  });

  it('prioritizes the selected pair, imported tokens, and ranking tokens', () => {
    const selected = createToken(1);
    const regular = createToken(2);
    const ranking = createToken(3);
    const imported = createToken(4, { imported: true, importedAt: 100 });

    const ordered = prioritizeTokenBalanceTokens({
      tokens: [regular, ranking, imported, selected],
      preferredTokens: [selected],
      rankingAddresses: [ranking.address],
    });

    expect(ordered.map((token) => token.symbol)).toEqual(['T1', 'T4', 'T3', 'T2']);
  });

  it('loads background balances sequentially in batches of 40', async () => {
    const tokens = Array.from({ length: 85 }, (_, index) => createToken(index + 1));

    await prefetchTokenListBalances({
      owner: '0x1111111111111111111111111111111111111111',
      tokens,
    });

    expect(balanceMocks.load).toHaveBeenCalledTimes(3);
    expect(balanceMocks.load.mock.calls.map(([, batch]) => batch.length)).toEqual([40, 40, 5]);
  });

  it('forces transaction tokens to bypass fresh cache entries', async () => {
    const token = createToken(1);
    balanceMocks.snapshot.mockReturnValueOnce({
      balances: { [`${token.chainId}:${token.address}`]: { raw: 1n, formatted: '1' } },
      states: { [`${token.chainId}:${token.address}`]: 'fresh' },
    });

    await prefetchTokenListBalances({
      owner: '0x1111111111111111111111111111111111111111',
      tokens: [token],
      force: true,
    });

    expect(balanceMocks.load).toHaveBeenCalledWith(
      '0x1111111111111111111111111111111111111111',
      [token],
      { force: true },
    );
  });
});
