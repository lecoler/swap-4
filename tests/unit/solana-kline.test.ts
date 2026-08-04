import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  fetchSolanaGeckoKlineData,
  findSolanaGeckoPoolForToken,
  KLINE_WINDOWS,
  resetSolanaKlineGeckoClientState,
} from '../../src/ecosystems/solana/domains/market/kline';
import { SOL_NATIVE_TOKEN_ID, USDT_MINT, WSOL_MINT } from '../../src/ecosystems/solana/domains/config';

function poolResponse(poolAddress: string, baseMint: string, quoteMint: string) {
  return new Response(
    JSON.stringify({
      data: [
        {
          attributes: { address: poolAddress },
          relationships: {
            base_token: { data: { id: `solana_${baseMint}` } },
            quote_token: { data: { id: `solana_${quoteMint}` } },
          },
        },
      ],
    }),
  );
}

describe('solana kline helpers', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    resetSolanaKlineGeckoClientState();
  });

  it('finds Solana GeckoTerminal pools and maps native SOL to WSOL', async () => {
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes(`/tokens/${WSOL_MINT}/pools`)) {
        return poolResponse('sol-pool-1', WSOL_MINT, USDT_MINT);
      }
      return new Response(JSON.stringify({ data: [] }));
    });
    vi.stubGlobal('fetch', fetcher);

    const pool = await findSolanaGeckoPoolForToken(
      { mint: SOL_NATIVE_TOKEN_ID, symbol: 'SOL' },
      { baseUrl: 'https://api.geckoterminal.com/api/v2' },
    );

    expect(pool).toMatchObject({ address: 'sol-pool-1', chartToken: 'base' });
    const firstUrl = String(fetcher.mock.calls[0]?.[0]);
    expect(firstUrl).toContain(`/networks/solana/tokens/${WSOL_MINT}/pools`);
    expect(firstUrl).not.toContain(`/tokens/${WSOL_MINT.toLowerCase()}/pools`);
  });

  it('loads Solana OHLCV from GeckoTerminal with selected chart direction', async () => {
    const fetcher = vi.fn(async () =>
      new Response(
        JSON.stringify({
          data: { attributes: { ohlcv_list: [[2, 1, 1.3, 0.9, 1.2, 8], [1, 1, 1.2, 0.8, 1.1, 7]] } },
        }),
      ),
    );
    vi.stubGlobal('fetch', fetcher);

    const data = await fetchSolanaGeckoKlineData('sol-pool-1', KLINE_WINDOWS[0], {
      baseUrl: 'https://api.geckoterminal.com/api/v2',
      chartToken: 'quote',
    });
    const calls = fetcher.mock.calls as unknown as Array<[URL, RequestInit?]>;
    const url = String(calls[0]?.[0]);

    expect(url).toContain('/networks/solana/pools/sol-pool-1/ohlcv/minute');
    expect(url).toContain('token=quote');
    expect(url).toContain('aggregate=5');
    expect(url).toContain('currency=usd');
    expect(data.map((item) => item.timestamp)).toEqual([1, 2]);
  });
});
