import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';
import { resolveConfirmedTradeExecutionPrice } from '../../src/ecosystems/evm/features/swap/page/trade-execution-price-runtime';

const getTokenPricesMock = vi.hoisted(() => vi.fn());
const getBscUnifiedHotTokensMock = vi.hoisted(() => vi.fn());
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

vi.mock('../../src/ecosystems/evm/domains/unified/chains/bsc/hot-tokens', () => ({
  getBscUnifiedHotTokens: getBscUnifiedHotTokensMock,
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
const hotToken: Token = {
  chainId: 56,
  address: '0x2222222222222222222222222222222222222222',
  symbol: 'NVDAB',
  decimals: 18,
};

describe('confirmed trade execution price runtime', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getBscUnifiedHotTokensMock.mockImplementation((chainId: number) => chainId === 56 ? [hotToken] : []);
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

  it('treats a BSC hot input token as the reference asset for the displayed buy price', async () => {
    getTokenPricesMock.mockResolvedValueOnce({ [hotToken.address.toLowerCase()]: 50 });

    await expect(resolveConfirmedTradeExecutionPrice({
      chainId: 56,
      tokenIn: hotToken,
      tokenOut: target,
      amountIn: '2',
      amountOut: '4',
    })).resolves.toEqual({
      tokenSymbol: 'NVDAB',
      side: 'buy',
      priceUsd: 25,
    });
    expect(getBscUnifiedHotTokensMock).toHaveBeenCalledWith(56);
    expect(getTokenPricesMock).toHaveBeenCalledWith(
      56,
      [hotToken],
      { [usdt.address.toLowerCase()]: 'routefi' },
      { quoteResult: undefined },
    );
  });

  it('treats a BSC hot output token as the reference asset for the displayed sell price', async () => {
    getTokenPricesMock.mockResolvedValueOnce({ [hotToken.address.toLowerCase()]: 50 });

    await expect(resolveConfirmedTradeExecutionPrice({
      chainId: 56,
      tokenIn: target,
      tokenOut: hotToken,
      amountIn: '4',
      amountOut: '2',
    })).resolves.toEqual({
      tokenSymbol: 'NVDAB',
      side: 'sell',
      priceUsd: 25,
    });
  });
});
