import { beforeEach, describe, expect, it, vi } from 'vitest';
import { normalizeSolanaPriceMint } from '../../src/ecosystems/solana/domains/price';
import {
  buildSolanaPriceUrl,
  clearSolanaPriceCache,
  fetchSolanaPrices,
  fetchSolanaPricesCached,
  SOLANA_PRICE_CACHE_TTL_MS,
} from '../../src/ecosystems/solana/domains/price';
import { SOL_NATIVE_TOKEN_ID, USDC_MINT, USDT_MINT, WSOL_MINT } from '../../src/ecosystems/solana/domains/config';

describe('solana price runtime', () => {
  beforeEach(() => {
    clearSolanaPriceCache();
  });

  it('builds Jupiter Price v3 URLs with native SOL normalized to WSOL and duplicate mints removed', () => {
    const url = new URL(buildSolanaPriceUrl([SOL_NATIVE_TOKEN_ID, WSOL_MINT, USDC_MINT, USDC_MINT]));

    expect(url.origin + url.pathname).toBe('https://lite-api.jup.ag/price/v3');
    expect(url.searchParams.get('ids')).toBe(`${WSOL_MINT},${USDC_MINT}`);
    expect(normalizeSolanaPriceMint(SOL_NATIVE_TOKEN_ID)).toBe(WSOL_MINT);
  });

  it('parses Jupiter Price v3 usdPrice payloads and keeps fallbacks for compatible price shapes', async () => {
    const fetcher = vi.fn(async (_input: RequestInfo | URL) => new Response(JSON.stringify({
      [WSOL_MINT]: {
        usdPrice: 148.5,
        blockId: 351_735_401,
        decimals: 9,
        priceChange24h: 0.05,
        liquidity: 98_000_000,
        createdAt: '2026-07-04T00:00:00.000Z',
      },
      [USDC_MINT]: { price: '1' },
      [USDT_MINT]: { tokenPrice: { price: '0.9998' } },
    })));

    const prices = await fetchSolanaPrices([SOL_NATIVE_TOKEN_ID, USDC_MINT, USDT_MINT], fetcher as unknown as typeof fetch);

    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(String(fetcher.mock.calls[0][0])).toContain('/price/v3?ids=');
    expect(prices[WSOL_MINT]).toMatchObject({
      usdPrice: 148.5,
      blockId: 351_735_401,
      decimals: 9,
      priceChange24h: 0.05,
      liquidity: 98_000_000,
    });
    expect(prices[USDC_MINT]?.usdPrice).toBe(1);
    expect(prices[USDT_MINT]?.usdPrice).toBe(0.9998);
  });

  it('dedupes in-flight requests and reuses cached Solana prices within the ttl', async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({
      [WSOL_MINT]: { usdPrice: 150 },
      [USDC_MINT]: { usdPrice: 1 },
    })));

    const [first, second] = await Promise.all([
      fetchSolanaPricesCached([SOL_NATIVE_TOKEN_ID, USDC_MINT], fetcher as unknown as typeof fetch, 1_000),
      fetchSolanaPricesCached([USDC_MINT, WSOL_MINT], fetcher as unknown as typeof fetch, 1_000),
    ]);

    expect(first).toEqual(second);
    expect(fetcher).toHaveBeenCalledTimes(1);

    await expect(fetchSolanaPricesCached([SOL_NATIVE_TOKEN_ID, USDC_MINT], fetcher as unknown as typeof fetch, 1_000 + SOLANA_PRICE_CACHE_TTL_MS - 1))
      .resolves.toEqual(first);
    expect(fetcher).toHaveBeenCalledTimes(1);

    await fetchSolanaPricesCached([SOL_NATIVE_TOKEN_ID, USDC_MINT], fetcher as unknown as typeof fetch, 1_000 + SOLANA_PRICE_CACHE_TTL_MS + 1);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});
