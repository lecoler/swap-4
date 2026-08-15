import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';
import { resolveConfirmedTradeExecutionPrice } from '../../src/ecosystems/evm/features/swap/page/trade-execution-price-runtime';

const getTokenPricesMock = vi.hoisted(() => vi.fn());
const buildKnownHandlerPoolKindsMock = vi.hoisted(() => vi.fn(() => ({
  '0x1111111111111111111111111111111111111111': 'routefi',
})));

vi.mock('../../src/ecosystems/evm/domains/handler/handler-token-price-client', () => ({
  HandlerTokenPriceClient: class HandlerTokenPriceClient {
    getTokenPrices = getTokenPricesMock;
  },
}));

vi.mock('../../src/ecosystems/evm/domains/tokens/common-tokens', () => ({
  getCommonTokens: () => [{
    chainId: 56,
    address: '0x1111111111111111111111111111111111111111',
    symbol: 'USDT',
    decimals: 18,
  }],
}));

vi.mock('../../src/ecosystems/evm/features/swap/page/swap-tax-token-helpers', () => ({
  buildKnownHandlerPoolKinds: buildKnownHandlerPoolKindsMock,
}));

const usdt: Token = {
  chainId: 56,
  address: '0x1111111111111111111111111111111111111111',
  symbol: 'USDT',
  decimals: 18,
};
const target: Token = {
  chainId: 56,
  address: '0x3333333333333333333333333333333333333333',
  symbol: 'NVDAB',
  decimals: 18,
};

describe('confirmed trade execution price runtime', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('queries a stable token price at confirmation instead of assuming one dollar', async () => {
    getTokenPricesMock.mockResolvedValueOnce({ [usdt.address.toLowerCase()]: 0.998 });

    await expect(resolveConfirmedTradeExecutionPrice({
      chainId: 56,
      tokenIn: usdt,
      tokenOut: target,
      amountIn: '1',
      amountOut: '0.005',
    })).resolves.toEqual({
      tokenSymbol: 'NVDAB',
      side: 'buy',
      priceUsd: 199.6,
    });
    expect(getTokenPricesMock).toHaveBeenCalledWith(
      56,
      [usdt],
      { [usdt.address.toLowerCase()]: 'routefi' },
      { quoteResult: undefined },
    );
  });

  it('returns no price when the confirmation-time price lookup has no result', async () => {
    getTokenPricesMock.mockResolvedValueOnce({});

    await expect(resolveConfirmedTradeExecutionPrice({
      chainId: 56,
      tokenIn: usdt,
      tokenOut: target,
      amountIn: '1',
      amountOut: '0.005',
    })).resolves.toBeUndefined();
  });
});
