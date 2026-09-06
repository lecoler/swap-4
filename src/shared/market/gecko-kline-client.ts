import type { KlinePoint, KlineWindow } from './kline';

const GECKO_POOL_DISCOVERY_PAGES = 2;
const RATE_LIMIT_COOLDOWN_MS = 60_000;

// Each ecosystem owns its cooldown state; the request implementation is shared.
export function createGeckoKlineClient() {
  let klineRateLimitedUntil = 0;
  function assertNotRateLimited(): void {
    if (Date.now() < klineRateLimitedUntil) throw new Error('GECKOTERMINAL_RATE_LIMITED');
  }

  function applyRateLimitCooldown(response: Response): never {
    const retryAfter = Number(response.headers.get('retry-after'));
    klineRateLimitedUntil = Date.now() + (Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : RATE_LIMIT_COOLDOWN_MS);
    throw new Error('GECKOTERMINAL_RATE_LIMITED');
  }

  function windowToGecko(window: KlineWindow): { timeframe: 'minute' | 'hour' | 'day'; aggregate: number } {
    return { timeframe: window.geckoTimeframe, aggregate: window.geckoAggregate };
  }

  function shouldFetchNextPoolsPage(payload: Record<string, unknown>, currentPage: number): boolean {
    const links = payload.links as { next?: unknown } | undefined;
    if (typeof links?.next === 'string' && links.next.length > 0) return currentPage < GECKO_POOL_DISCOVERY_PAGES;

    const meta = payload.meta as { total_pages?: unknown } | undefined;
    const totalPages = Number(meta?.total_pages);
    return Number.isFinite(totalPages) && currentPage < Math.min(totalPages, GECKO_POOL_DISCOVERY_PAGES);
  }

  async function fetchGeckoTokenPools(
    network: string,
    tokenAddress: string,
    options?: { signal?: AbortSignal; baseUrl?: string },
  ): Promise<unknown[]> {
    assertNotRateLimited();

    const baseUrl = options?.baseUrl?.replace(/\/$/, '') || 'https://api.geckoterminal.com/api/v2';
    const pools: unknown[] = [];
    for (let page = 1; page <= GECKO_POOL_DISCOVERY_PAGES; page += 1) {
      const url = new URL(`${baseUrl}/networks/${network}/tokens/${tokenAddress}/pools`, globalThis.location?.origin ?? 'http://localhost');
      url.searchParams.set('include', 'base_token,quote_token');
      url.searchParams.set('order', 'h24_volume_usd_desc');
      url.searchParams.set('page', String(page));

      const response = await fetch(url, { method: 'GET', signal: options?.signal });
      if (response.status === 429) applyRateLimitCooldown(response);

      const payload = (await response.json()) as Record<string, unknown>;
      if (!response.ok || !Array.isArray(payload.data)) break;
      pools.push(...payload.data);
      if (payload.data.length === 0 || !shouldFetchNextPoolsPage(payload, page)) break;
    }
    return pools;
  }

  async function fetchGeckoKlineData(
    network: string,
    poolAddress: string,
    klineWindow: KlineWindow,
    options?: { signal?: AbortSignal; baseUrl?: string; chartToken?: 'base' | 'quote' },
  ): Promise<KlinePoint[]> {
    assertNotRateLimited();

    const { timeframe, aggregate } = windowToGecko(klineWindow);
    const baseUrl = options?.baseUrl?.replace(/\/$/, '') || 'https://api.geckoterminal.com/api/v2';
    const url = new URL(
      `${baseUrl}/networks/${network}/pools/${poolAddress}/ohlcv/${timeframe}`,
      globalThis.location?.origin ?? 'http://localhost',
    );
    url.searchParams.set('token', options?.chartToken ?? 'base');
    url.searchParams.set('aggregate', String(aggregate));
    url.searchParams.set('limit', '100');
    url.searchParams.set('currency', 'usd');

    const response = await fetch(url, { method: 'GET', signal: options?.signal });
    if (response.status === 429) applyRateLimitCooldown(response);

    const payload = await response.json();
    const candles = payload?.data?.attributes?.ohlcv_list;
    if (!response.ok || !Array.isArray(candles)) throw new Error('KLINE_UNAVAILABLE');

    return candles
      .map((item: unknown[]) => ({
        timestamp: Number(item[0] ?? 0),
        open: Number(item[1] ?? 0),
        high: Number(item[2] ?? 0),
        low: Number(item[3] ?? 0),
        close: Number(item[4] ?? 0),
        volume: Number(item[5] ?? 0),
      }))
      .filter((item: KlinePoint) => item.timestamp > 0 && item.open > 0 && item.close > 0 && item.low > 0 && item.high > 0)
      .sort((left: KlinePoint, right: KlinePoint) => left.timestamp - right.timestamp);
  }

  return { fetchTokenPools: fetchGeckoTokenPools, fetchCandles: fetchGeckoKlineData, reset: () => { klineRateLimitedUntil = 0; } };
}
