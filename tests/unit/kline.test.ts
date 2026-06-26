import { describe, expect, it, vi } from 'vitest';
import {
  extractChartPoolAddress,
  fetchGeckoKlineData,
  fetchKlineData,
  findGeckoPoolForPair,
  KLINE_WINDOWS,
} from '../../src/domains/market/kline';
import type { PreviewQuote, Token } from '../../src/domains/routefi/types';

describe('kline data helpers', () => {
  it('extracts explicit pool fields from preview route data', () => {
    const preview = {
      previewQuoteId: 'pq_1',
      quoteSide: 'EXACT_INPUT',
      route: {
        path: ['0x0000000000000000000000000000000000000000'],
        legs: [{ poolAddress: '0x2222222222222222222222222222222222222222' }],
      },
    } satisfies PreviewQuote;

    expect(extractChartPoolAddress(preview)).toBe('0x2222222222222222222222222222222222222222');
  });

  it('loads MuskSwap kline response into sorted candle points', async () => {
    const fetcher = vi.fn(async () =>
      new Response(
        JSON.stringify({
          code: 200,
          data: [
            { timestamp: 2, O: '1.1', C: '1.3', L: '1', H: '1.4', volume: '9' },
            { timestamp: 1, O: '1', C: '1.2', L: '0.9', H: '1.25', volume: '8' },
          ],
        }),
      ),
    );
    vi.stubGlobal('fetch', fetcher);

    const data = await fetchKlineData(56, '0x2222222222222222222222222222222222222222', KLINE_WINDOWS[0], {
      baseUrl: '/musk-api',
    });
    const calls = fetcher.mock.calls as unknown as Array<[URL, RequestInit?]>;

    expect(String(calls[0][0])).toContain('/musk-api/api/openapi/kcharts/getChart?chainId=56');
    expect(String(calls[0][0])).toContain('timeframe=1');
    expect(data.map((item) => item.timestamp)).toEqual([1, 2]);
    expect(data[0].close).toBe(1.2);
  });

  it('finds a GeckoTerminal pool for a token pair and loads OHLCV candles', async () => {
    const bnb = {
      chainId: 56,
      address: '0x0000000000000000000000000000000000000000',
      symbol: 'BNB',
      decimals: 18,
    } satisfies Token;
    const usdt = {
      chainId: 56,
      address: '0x55d398326f99059ff775485246999027b3197955',
      symbol: 'USDT',
      decimals: 18,
    } satisfies Token;
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input).toLowerCase();
      if (
        url.includes('/tokens/0x55d398326f99059ff775485246999027b3197955/pools') ||
        url.includes('/tokens/0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c/pools')
      ) {
        return new Response(
          JSON.stringify({
            data: [
              {
                attributes: { address: '0x172fcd41e0913e95784454622d1c3724f546f849' },
                relationships: {
                  base_token: { data: { id: 'bsc_0x55d398326f99059ff775485246999027b3197955' } },
                  quote_token: { data: { id: 'bsc_0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c' } },
                },
              },
            ],
          }),
        );
      }
      return new Response(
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
      );
    });
    vi.stubGlobal('fetch', fetcher);

    const pool = await findGeckoPoolForPair(56, bnb, usdt, { baseUrl: 'https://api.geckoterminal.com/api/v2' });
    expect(pool).toEqual({
      address: '0x172fcd41e0913e95784454622d1c3724f546f849',
      source: 'geckoterminal',
      chartToken: 'quote',
    });
    if (!pool) throw new Error('pool should be resolved');

    const data = await fetchGeckoKlineData(56, pool.address, KLINE_WINDOWS[0], {
      baseUrl: 'https://api.geckoterminal.com/api/v2',
      chartToken: pool.chartToken,
    });
    expect(String((fetcher.mock.calls as unknown as Array<[URL, RequestInit?]>)[1][0])).toContain('token=quote');
    expect(data.map((item) => item.timestamp)).toEqual([1, 2]);
    expect(data[0]).toMatchObject({ open: 1, high: 1.25, low: 0.9, close: 1.2, volume: 8 });
  });
});
