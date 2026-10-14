import { describe, expect, it, vi } from 'vitest';
import type { WalletState } from '../../src/ecosystems/evm/domains/wallet/wallet-types';
import { executePostTxRefresh } from '../../src/ecosystems/evm/features/swap/page/post-tx-refresh-runtime';
import { HandlerTokenPriceClient } from '../../src/ecosystems/evm/domains/handler/handler-token-price-client';
import type { QuoteResult } from '../../src/ecosystems/evm/domains/quotes/quote-source';

const mocks = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock('../../src/ecosystems/evm/features/swap/orchestration/post-tx-refresh', () => ({ runPostTxAggregateRefresh: mocks.refresh }));

describe('post transaction refresh context', () => {
  it('uses submitted route pools instead of the unscoped aggregate prices', async () => {
    const address = '0x1111111111111111111111111111111111111111';
    const token = { address, chainId: 56, symbol: 'T', decimals: 18 } as const;
    const wallet:WalletState = { account: address, chainId: 56, walletId: 'metamask', provider: { request: vi.fn() } };
    const quote:QuoteResult = { sourceId: 'external:swap-aggregator', requestKey: 'test', routeLabel: '', routeTokens: [],
      raw: { kind: 'swap-aggregator-v1', deployment: { chainId: 56, revision: 'test' }, routeHash: 'selected' } };
    mocks.refresh.mockResolvedValue({ payBalance: '1', receiveBalance: '2', prices: { [address]: 99 } });
    const read = vi.spyOn(HandlerTokenPriceClient.prototype, 'getTokenPrices').mockResolvedValue({ [address]: 3 });
    const onPrices = vi.fn();
    try {
      await executePostTxRefresh({ chainId: 56, walletAccount: address, tokenIn: token, tokenOut: token,
        snapshot: { wallet, tokenIn: token, tokenOut: token, priceQuoteResult: quote }, onBalances: vi.fn(), onPrices });
      expect(read.mock.calls[0][3]?.quoteResult).toBe(quote);expect(onPrices).toHaveBeenCalledWith({ [address]: 3 });
    } finally { read.mockRestore(); }
  });
  it.each(['chain', 'account', 'selection', 'late'] as const)('refreshes the submitted chain but does not publish into another %s context', async (change) => {
    const a = '0x1111111111111111111111111111111111111111', b = '0x2222222222222222222222222222222222222222';
    const token = { address: a, chainId: 4663, symbol: 'T', decimals: 18 } as const;
    const wallet: WalletState = { account: a, chainId: 4663, walletId: 'metamask', provider: { request: vi.fn() } };
    const onBalances = vi.fn(), onPrices = vi.fn();
    mocks.refresh.mockReset().mockResolvedValue({ payBalance: '1', receiveBalance: '2', prices: {} });
    await executePostTxRefresh({ chainId: change === 'chain' ? 56 : 4663,
      walletAccount: change === 'account' ? b : a,
      tokenIn: change === 'selection' ? { ...token, address: b } : token, tokenOut: token,
      snapshot: { wallet, tokenIn: token, tokenOut: token }, onBalances, onPrices, isCurrent: () => change !== 'late' });
    expect(mocks.refresh).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ chainId: 4663, owner: a }));
    expect(onBalances).not.toHaveBeenCalled();expect(onPrices).not.toHaveBeenCalled();
  });
});
