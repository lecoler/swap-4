import { describe, expect, it, vi } from 'vitest';
import { runPostTxAggregateRefresh } from '../../src/ecosystems/evm/features/swap/orchestration/post-tx-refresh';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';
import { getTokenBalanceSnapshot } from '../../src/ecosystems/evm/domains/wallet/token-balances';

const bnb: Token = {
  chainId: 56,
  address: '0x0000000000000000000000000000000000000000',
  symbol: 'BNB',
  name: 'BNB',
  decimals: 18,
};

const token: Token = {
  chainId: 56,
  address: '0x02bcc4c181b83a8c0a342bc003389cbecb4bc54d',
  symbol: 'TAX',
  name: 'Tax Token',
  decimals: 18,
};

describe('post tx refresh', () => {
  it('executes balances and handler price in one aggregate read plan', async () => {
    const execute = vi.fn(async (_input: {
      chainId: number;
      source: string;
      plan: { items: Array<{ id: string }> };
    }) => ({
      items: {},
      values: {
        [`balance.${bnb.chainId}:${bnb.address.toLowerCase()}`]: {
          key: `${bnb.chainId}:${bnb.address.toLowerCase()}`,
          balance: { raw: 1n, formatted: '1' },
        },
        [`balance.${token.chainId}:${token.address.toLowerCase()}`]: {
          key: `${token.chainId}:${token.address.toLowerCase()}`,
          balance: { raw: 2n, formatted: '2' },
        },
        'handler.price': {
          [token.address.toLowerCase()]: 0.1,
        },
      },
    }));

    const result = await runPostTxAggregateRefresh({
      chainId: 56,
      owner: '0x1111111111111111111111111111111111111111',
      tokenIn: bnb,
      tokenOut: token,
      poolKinds: { [token.address.toLowerCase()]: 'routefi' },
      execute,
    });

    expect(execute).toHaveBeenCalledOnce();
    const call = execute.mock.calls[0]?.[0];
    expect(call).toMatchObject({
      chainId: 56,
      source: 'post-tx-refresh',
    });
    expect(call?.plan.items.map((item) => item.id)).toEqual([
      `balance.${bnb.chainId}:${bnb.address.toLowerCase()}`,
      `balance.${token.chainId}:${token.address.toLowerCase()}`,
      'handler.price',
    ]);
    expect(result).toEqual({
      payBalance: '1',
      receiveBalance: '2',
      prices: { [token.address.toLowerCase()]: 0.1 },
    });
    expect(getTokenBalanceSnapshot('0x1111111111111111111111111111111111111111', [bnb, token]).balances).toMatchObject({
      [`56:${bnb.address}`]: { formatted: '1' }, [`56:${token.address}`]: { formatted: '2' },
    });
  });
});
