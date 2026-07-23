import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  fetchGeckoKlineData,
  findGeckoPoolForPair,
  KLINE_WINDOWS,
  resetKlineGeckoClientState,
  type KlineTokenRef,
} from '../../src/ecosystems/evm/domains/market/kline';

const tokenA: KlineTokenRef = {
  chainId: 56,
  address: '0x1111111111111111111111111111111111111111',
  symbol: 'AAA',
};

const tokenB: KlineTokenRef = {
  chainId: 56,
  address: '0x2222222222222222222222222222222222222222',
  symbol: 'BBB',
};

const bnb: KlineTokenRef = {
  chainId: 56,
  address: '0x0000000000000000000000000000000000000000',
  symbol: 'BNB',
};

const usdt: KlineTokenRef = {
  chainId: 56,
  address: '0x55d398326f99059ff775485246999027b3197955',
  symbol: 'USDT',
};

function poolResponse(poolAddress: string, baseAddress: string, quoteAddress: string) {
  return new Response(
    JSON.stringify({
      data: [
        {
          attributes: { address: poolAddress },
          relationships: {
            base_token: { data: { id: `bsc_${baseAddress.toLowerCase()}` } },
            quote_token: { data: { id: `bsc_${quoteAddress.toLowerCase()}` } },
          },
        },
      ],
    }),
  );
}

describe('kline data helpers', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    resetKlineGeckoClientState();
  });

  it('exposes the requested GeckoTerminal windows in display order', () => {
    expect(KLINE_WINDOWS.map((item) => item.label)).toEqual(['5m', '15m', '1h', '4h', '1D']);
  });

  it('finds the highest-volume GeckoTerminal pool for the selected token pair without RouteFi data', async () => {
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input).toLowerCase();
      if (url.includes('/tokens/0x1111111111111111111111111111111111111111/pools')) {
        return new Response(JSON.stringify({ data: [] }));
      }
      if (url.includes('/tokens/0x2222222222222222222222222222222222222222/pools')) {
        return poolResponse(
          '0x3333333333333333333333333333333333333333',
          tokenB.address,
          tokenA.address,
        );
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetcher);

    const pool = await findGeckoPoolForPair(56, tokenA, tokenB, {
      baseUrl: 'https://api.geckoterminal.com/api/v2',
    });

    expect(pool).toMatchObject({
      address: '0x3333333333333333333333333333333333333333',
      source: 'geckoterminal',
      chartToken: 'quote',
      exactPair: true,
      baseTokenAddress: tokenB.address,
      quoteTokenAddress: tokenA.address,
      counterpartTokenAddress: tokenB.address,
    });
    expect(fetcher).toHaveBeenCalledWith(
      expect.objectContaining({
        search: expect.stringContaining('order=h24_volume_usd_desc'),
      }),
      expect.any(Object),
    );
    expect(fetcher).toHaveBeenCalledWith(
      expect.objectContaining({
        search: expect.stringContaining('include=base_token%2Cquote_token'),
      }),
      expect.any(Object),
    );
  });

  it('returns undefined when GeckoTerminal has no pool for the selected pair', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ data: [] }))));

    await expect(
      findGeckoPoolForPair(56, tokenA, tokenB, { baseUrl: 'https://api.geckoterminal.com/api/v2' }),
    ).resolves.toBeUndefined();
  });

  it('falls back to the highest-volume Base pool for the chart token when the selected pair has no direct pool', async () => {
    const baseToken: KlineTokenRef = {
      chainId: 8453,
      address: '0x0c5142bc58f9a61ab8c3d2085dd2f4e550c5ce0b',
      symbol: 'RUSSELL',
    };
    const baseUsdc: KlineTokenRef = {
      chainId: 8453,
      address: '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913',
      symbol: 'USDC',
    };
    const baseWeth = '0x4200000000000000000000000000000000000006';
    const fallbackPool = '0xea8b7ed6170e0ea3703dde6b496b065a8ececd7b';
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input).toLowerCase();
      if (url.includes(`/tokens/${baseToken.address}/pools`)) {
        return new Response(JSON.stringify({
          data: [{
            attributes: { address: fallbackPool },
            relationships: {
              base_token: { data: { id: `base_${baseToken.address}` } },
              quote_token: { data: { id: `base_${baseWeth}` } },
            },
          }],
          included: [
            { id: `base_${baseToken.address}`, type: 'token', attributes: { symbol: 'RUSSELL' } },
            { id: `base_${baseWeth}`, type: 'token', attributes: { symbol: 'WETH' } },
          ],
        }));
      }
      return new Response(JSON.stringify({ data: [] }));
    });
    vi.stubGlobal('fetch', fetcher);

    await expect(
      findGeckoPoolForPair(8453, baseToken, baseUsdc, {
        baseUrl: 'https://api.geckoterminal.com/api/v2',
      }),
    ).resolves.toMatchObject({
      address: fallbackPool,
      chartToken: 'base',
      exactPair: false,
      counterpartTokenAddress: baseWeth,
      counterpartTokenSymbol: 'WETH',
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('maps native tokens to wrapped native addresses for GeckoTerminal pool discovery', async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ data: [] })));
    vi.stubGlobal('fetch', fetcher);

    await findGeckoPoolForPair(56, bnb, usdt, { baseUrl: 'https://api.geckoterminal.com/api/v2' });

    const calls = fetcher.mock.calls as unknown as Array<[URL, RequestInit?]>;
    expect(String(calls[0]?.[0]).toLowerCase()).toContain(
      '/tokens/0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c/pools',
    );
  });

  it('loads GeckoTerminal OHLCV candles in the selected pair direction', async () => {
    const fetcher = vi.fn(async () =>
      new Response(
        JSON.stringify({
          data: {
            attributes: {
              ohlcv_list: [
                [2, 1.1, 1.4, 1, 1.3, 9],
                [1, 1, 1.25, 0.9, 1.2, 8],
              ],
            },
          },
        }),
      ),
    );
    vi.stubGlobal('fetch', fetcher);

    const data = await fetchGeckoKlineData(
      56,
      '0x3333333333333333333333333333333333333333',
      KLINE_WINDOWS[0],
      {
        baseUrl: 'https://api.geckoterminal.com/api/v2',
        chartToken: 'quote',
      },
    );
    const calls = fetcher.mock.calls as unknown as Array<[URL, RequestInit?]>;
    const url = String(calls[0]?.[0]);

    expect(url).toContain('/networks/bsc/pools/0x3333333333333333333333333333333333333333/ohlcv/minute');
    expect(url).toContain('token=quote');
    expect(url).toContain('aggregate=5');
    expect(url).toContain('limit=100');
    expect(url).toContain('currency=token');
    expect(data.map((item) => item.timestamp)).toEqual([1, 2]);
    expect(data[0]).toMatchObject({ open: 1, high: 1.25, low: 0.9, close: 1.2, volume: 8 });
  });

  it('maps the 4h window to GeckoTerminal hourly aggregation', async () => {
    const fetcher = vi.fn(async () =>
      new Response(
        JSON.stringify({
          data: {
            attributes: {
              ohlcv_list: [[1, 1, 1.25, 0.9, 1.2, 8]],
            },
          },
        }),
      ),
    );
    vi.stubGlobal('fetch', fetcher);

    const fourHour = KLINE_WINDOWS.find((item) => item.label === '4h');
    expect(fourHour).toBeTruthy();
    await fetchGeckoKlineData(56, '0x3333333333333333333333333333333333333333', fourHour!, {
      baseUrl: 'https://api.geckoterminal.com/api/v2',
    });

    const calls = fetcher.mock.calls as unknown as Array<[URL, RequestInit?]>;
    const url = String(calls[0]?.[0]);
    expect(url).toContain('/ohlcv/hour');
    expect(url).toContain('aggregate=4');
  });

  it('stops requesting during GeckoTerminal kline rate-limit cooldown', async () => {
    const fetcher = vi.fn(async () =>
      new Response(JSON.stringify({}), {
        status: 429,
        headers: { 'retry-after': '60' },
      }),
    );
    vi.stubGlobal('fetch', fetcher);

    await expect(
      fetchGeckoKlineData(56, '0x3333333333333333333333333333333333333333', KLINE_WINDOWS[0], {
        baseUrl: 'https://api.geckoterminal.com/api/v2',
      }),
    ).rejects.toThrow('GECKOTERMINAL_RATE_LIMITED');
    await expect(
      fetchGeckoKlineData(56, '0x3333333333333333333333333333333333333333', KLINE_WINDOWS[0], {
        baseUrl: 'https://api.geckoterminal.com/api/v2',
      }),
    ).rejects.toThrow('GECKOTERMINAL_RATE_LIMITED');
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
