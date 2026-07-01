import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GeckoTerminalClient, resetGeckoTerminalClientState } from '../../src/ecosystems/evm/domains/market/geckoterminal';
import { buildPriceCacheKey, clearPriceCache, getCachedPrices, PRICE_CACHE_TTL_MS, setCachedPrices } from '../../src/ecosystems/evm/domains/market/price-cache';
import { calculateUsdValuation } from '../../src/ecosystems/evm/domains/market/usd-valuation';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';

const tokenIn: Token = {
  chainId: 1,
  address: '0x1111111111111111111111111111111111111111',
  symbol: 'A',
  name: 'A',
  decimals: 6,
};

const tokenOut: Token = {
  chainId: 1,
  address: '0x2222222222222222222222222222222222222222',
  symbol: 'B',
  name: 'B',
  decimals: 18,
};

describe('market prices', () => {
  beforeEach(() => {
    resetGeckoTerminalClientState();
  });

  it('loads simple token prices from GeckoTerminal', async () => {
    const fetcher = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          data: {
            attributes: {
              token_prices: {
                [tokenIn.address.toLowerCase()]: '1',
              },
            },
          },
        }),
      ),
    );
    const client = new GeckoTerminalClient('https://api.geckoterminal.com/api/v2', fetcher);

    const prices = await client.getTokenPrices('eth', [tokenIn.address]);

    expect(prices[tokenIn.address.toLowerCase()]).toBe(1);
  });

  it('maps native zero address to wrapped native address when requesting prices', async () => {
    const fetcher = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          data: {
            attributes: {
              token_prices: {
                '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c': '640',
                '0x924fa68a0fc644485b8df8abfa0a41c2e7744444': '0.2',
              },
            },
          },
        }),
      ),
    );
    const client = new GeckoTerminalClient('https://api.geckoterminal.com/api/v2', fetcher);

    const prices = await client.getTokenPrices('bsc', [
      '0x0000000000000000000000000000000000000000',
      '0x924fa68a0fc644485b8df8abfa0a41c2e7744444',
    ]);

    expect(String(fetcher.mock.calls[0][0])).toContain(
      '/simple/networks/bsc/token_price/0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c,0x924fa68a0fc644485b8df8abfa0a41c2e7744444',
    );
    expect(String(fetcher.mock.calls[0][0])).not.toContain('0x0000000000000000000000000000000000000000');
    expect(prices['0x0000000000000000000000000000000000000000']).toBe(640);
    expect(prices['0x924fa68a0fc644485b8df8abfa0a41c2e7744444']).toBe(0.2);
  });

  it('deduplicates in-flight price requests', async () => {
    const fetcher = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ data: { attributes: { token_prices: { [tokenIn.address.toLowerCase()]: '1' } } } })),
    );
    const client = new GeckoTerminalClient('https://api.geckoterminal.com/api/v2', fetcher);

    await Promise.all([client.getTokenPrices('eth', [tokenIn.address]), client.getTokenPrices('eth', [tokenIn.address])]);

    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('stops requesting during GeckoTerminal 429 cooldown', async () => {
    const fetcher = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ message: 'Too Many Requests' }), {
        status: 429,
        headers: { 'retry-after': '30' },
      }),
    );
    const client = new GeckoTerminalClient('https://api.geckoterminal.com/api/v2', fetcher);

    await expect(client.getTokenPrices('eth', [tokenIn.address])).rejects.toThrow('GECKOTERMINAL_RATE_LIMITED');
    await expect(client.getTokenPrices('eth', [tokenIn.address])).rejects.toThrow('GECKOTERMINAL_RATE_LIMITED');

    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('calculates USD valuation and estimated quote impact', () => {
    const result = calculateUsdValuation({
      tokenIn,
      tokenOut,
      amountInUnits: '100000000',
      amountOutUnits: '90000000000000000000',
      prices: {
        [tokenIn.address.toLowerCase()]: 1,
        [tokenOut.address.toLowerCase()]: 1,
      },
    });

    expect(result.amountInUsd).toBe(100);
    expect(result.amountOutUsd).toBe(90);
    expect(result.estimatedImpactBps).toBe(1000);
  });

  it('keeps input USD valuation when output quote is unavailable', () => {
    const result = calculateUsdValuation({
      tokenIn,
      tokenOut,
      amountInUnits: '25000000',
      prices: {
        [tokenIn.address.toLowerCase()]: 2,
        [tokenOut.address.toLowerCase()]: 1,
      },
    });

    expect(result.amountInUsd).toBe(50);
    expect(result.amountOutUsd).toBeUndefined();
    expect(result.estimatedImpactBps).toBeUndefined();
  });

  it('reuses cached token prices within the ttl', () => {
    clearPriceCache();
    const key = buildPriceCacheKey('eth', [tokenOut.address, tokenIn.address]);
    const prices = { [tokenIn.address.toLowerCase()]: 1 };

    setCachedPrices(key, prices, 1000);

    expect(getCachedPrices(key, 1000 + PRICE_CACHE_TTL_MS - 1)).toEqual(prices);
    expect(getCachedPrices(key, 1000 + PRICE_CACHE_TTL_MS + 1)).toBeUndefined();
  });
});
