import { isNativeSolanaToken, normalizeSolanaMintForApi } from '../address';
import { WSOL_MINT } from '../config';
import { KLINE_WINDOWS, type KlinePoint, type KlineWindow } from '../../../../shared/market/kline';

export { KLINE_WINDOWS, type KlinePoint, type KlineWindow };

export interface SolanaKlineTokenRef {
  mint: string;
  symbol?: string;
}

export interface SolanaKlinePool {
  address: string;
  source: 'geckoterminal';
  chartToken: 'base' | 'quote';
  baseTokenAddress?: string;
  quoteTokenAddress?: string;
}

const GECKO_POOL_DISCOVERY_PAGES = 2;
const RATE_LIMIT_COOLDOWN_MS = 60_000;
const SOLANA_GECKO_NETWORK = 'solana';

let klineRateLimitedUntil = 0;

export function resetSolanaKlineGeckoClientState(): void {
  klineRateLimitedUntil = 0;
}

function assertNotRateLimited(): void {
  if (Date.now() < klineRateLimitedUntil) throw new Error('GECKOTERMINAL_RATE_LIMITED');
}

function applyRateLimitCooldown(response: Response): never {
  const retryAfter = Number(response.headers.get('retry-after'));
  klineRateLimitedUntil = Date.now() + (Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : RATE_LIMIT_COOLDOWN_MS);
  throw new Error('GECKOTERMINAL_RATE_LIMITED');
}

function normalizeGeckoMint(token: SolanaKlineTokenRef | undefined): string | undefined {
  if (!token) return undefined;
  return isNativeSolanaToken(token.mint) ? WSOL_MINT : normalizeSolanaMintForApi(token.mint);
}

function tokenIdMint(id: string | undefined): string | undefined {
  const parts = id?.split('_');
  return parts?.[parts.length - 1];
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

function uniqueMintsPreservingCase(mints: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const mint of mints) {
    const key = mint.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(mint);
  }
  return result;
}

async function fetchGeckoTokenPools(
  tokenMint: string,
  options?: { signal?: AbortSignal; baseUrl?: string },
): Promise<unknown[]> {
  assertNotRateLimited();

  const baseUrl = options?.baseUrl?.replace(/\/$/, '') || 'https://api.geckoterminal.com/api/v2';
  const pools: unknown[] = [];
  for (let page = 1; page <= GECKO_POOL_DISCOVERY_PAGES; page += 1) {
    const url = new URL(`${baseUrl}/networks/${SOLANA_GECKO_NETWORK}/tokens/${tokenMint}/pools`, globalThis.location?.origin ?? 'http://localhost');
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

function resolvePoolForPair(rawPool: unknown, chartMint: string, counterpartMint: string): SolanaKlinePool | undefined {
  if (!rawPool || typeof rawPool !== 'object') return undefined;
  const pool = rawPool as {
    attributes?: { address?: unknown };
    relationships?: {
      base_token?: { data?: { id?: string } };
      quote_token?: { data?: { id?: string } };
    };
  };
  const address = pool.attributes?.address;
  if (typeof address !== 'string' || !address) return undefined;

  const baseTokenAddress = tokenIdMint(pool.relationships?.base_token?.data?.id);
  const quoteTokenAddress = tokenIdMint(pool.relationships?.quote_token?.data?.id);
  if (!baseTokenAddress || !quoteTokenAddress) return undefined;

  const chart = chartMint.toLowerCase();
  const counterpart = counterpartMint.toLowerCase();
  const base = baseTokenAddress.toLowerCase();
  const quote = quoteTokenAddress.toLowerCase();
  const matchesPair = (base === chart && quote === counterpart) || (base === counterpart && quote === chart);
  if (!matchesPair) return undefined;

  return {
    address,
    source: 'geckoterminal',
    chartToken: base === chart ? 'base' : 'quote',
    baseTokenAddress,
    quoteTokenAddress,
  };
}

export async function findSolanaGeckoPoolForPair(
  chartToken: SolanaKlineTokenRef | undefined,
  counterpartToken: SolanaKlineTokenRef | undefined,
  options?: { signal?: AbortSignal; baseUrl?: string },
): Promise<SolanaKlinePool | undefined> {
  const chartMint = normalizeGeckoMint(chartToken);
  const counterpartMint = normalizeGeckoMint(counterpartToken);
  if (!chartMint || !counterpartMint) return undefined;

  const queryMints = uniqueMintsPreservingCase([chartMint, counterpartMint]);
  const pools: unknown[] = [];
  const seenPools = new Set<string>();
  for (const queryMint of queryMints) {
    const tokenPools = await fetchGeckoTokenPools(queryMint, options);
    for (const pool of tokenPools) {
      const address = (pool as { attributes?: { address?: unknown } } | undefined)?.attributes?.address;
      const key = typeof address === 'string' ? address.toLowerCase() : '';
      if (key && seenPools.has(key)) continue;
      if (key) seenPools.add(key);
      pools.push(pool);
    }
  }

  for (const pool of pools) {
    const resolved = resolvePoolForPair(pool, chartMint, counterpartMint);
    if (resolved) return resolved;
  }
  return undefined;
}

export async function fetchSolanaGeckoKlineData(
  poolAddress: string,
  klineWindow: KlineWindow,
  options?: { signal?: AbortSignal; baseUrl?: string; chartToken?: 'base' | 'quote' },
): Promise<KlinePoint[]> {
  assertNotRateLimited();

  const { timeframe, aggregate } = windowToGecko(klineWindow);
  const baseUrl = options?.baseUrl?.replace(/\/$/, '') || 'https://api.geckoterminal.com/api/v2';
  const url = new URL(`${baseUrl}/networks/${SOLANA_GECKO_NETWORK}/pools/${poolAddress}/ohlcv/${timeframe}`, globalThis.location?.origin ?? 'http://localhost');
  url.searchParams.set('token', options?.chartToken ?? 'base');
  url.searchParams.set('aggregate', String(aggregate));
  url.searchParams.set('limit', '100');
  url.searchParams.set('currency', 'token');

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
