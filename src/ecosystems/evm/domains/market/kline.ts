import { getChain, ZERO_ADDRESS } from '../../config/chains';
import { isHexAddress } from '../tokens/address-format';

export interface KlinePoint {
  timestamp: number;
  open: number;
  close: number;
  low: number;
  high: number;
  volume?: number;
}

export interface KlineWindow {
  label: string;
  apiValue: number;
  geckoTimeframe: 'minute' | 'hour' | 'day';
  geckoAggregate: number;
}

export interface KlineTokenRef {
  chainId?: number;
  address: `0x${string}`;
  symbol?: string;
}

export interface KlinePool {
  address: `0x${string}`;
  source: 'geckoterminal';
  chartToken: 'base' | 'quote';
  baseTokenAddress?: `0x${string}`;
  quoteTokenAddress?: `0x${string}`;
}

export const KLINE_WINDOWS: KlineWindow[] = [
  { label: '5m', apiValue: 5, geckoTimeframe: 'minute', geckoAggregate: 5 },
  { label: '15m', apiValue: 15, geckoTimeframe: 'minute', geckoAggregate: 15 },
  { label: '1h', apiValue: 60, geckoTimeframe: 'hour', geckoAggregate: 1 },
  { label: '4h', apiValue: 240, geckoTimeframe: 'hour', geckoAggregate: 4 },
  { label: '1D', apiValue: 1440, geckoTimeframe: 'day', geckoAggregate: 1 },
];

const GECKO_POOL_DISCOVERY_PAGES = 2;
const RATE_LIMIT_COOLDOWN_MS = 60_000;

let klineRateLimitedUntil = 0;

export function resetKlineGeckoClientState(): void {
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

function normalizeGeckoAddress(chainId: number, token: KlineTokenRef | undefined): `0x${string}` | undefined {
  if (!token) return undefined;
  if (token.address.toLowerCase() !== ZERO_ADDRESS) return token.address;
  return getChain(chainId).wrappedNative?.address;
}

function tokenIdAddress(id: string | undefined): `0x${string}` | undefined {
  const parts = id?.split('_');
  const address = parts?.[parts.length - 1];
  return isHexAddress(address) ? address : undefined;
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
  tokenAddress: `0x${string}`,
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

function resolvePoolForPair(
  rawPool: unknown,
  chartAddress: `0x${string}`,
  counterpartAddress: `0x${string}`,
): KlinePool | undefined {
  if (!rawPool || typeof rawPool !== 'object') return undefined;
  const pool = rawPool as {
    attributes?: { address?: unknown };
    relationships?: {
      base_token?: { data?: { id?: string } };
      quote_token?: { data?: { id?: string } };
    };
  };
  const address = pool.attributes?.address;
  if (!isHexAddress(address)) return undefined;

  const baseTokenAddress = tokenIdAddress(pool.relationships?.base_token?.data?.id);
  const quoteTokenAddress = tokenIdAddress(pool.relationships?.quote_token?.data?.id);
  if (!baseTokenAddress || !quoteTokenAddress) return undefined;

  const chart = chartAddress.toLowerCase();
  const counterpart = counterpartAddress.toLowerCase();
  const base = baseTokenAddress.toLowerCase();
  const quote = quoteTokenAddress.toLowerCase();
  const matchesPair =
    (base === chart && quote === counterpart) ||
    (base === counterpart && quote === chart);
  if (!matchesPair) return undefined;

  return {
    address,
    source: 'geckoterminal',
    chartToken: base === chart ? 'base' : 'quote',
    baseTokenAddress,
    quoteTokenAddress,
  };
}

export async function findGeckoPoolForPair(
  chainId: number,
  chartToken: KlineTokenRef | undefined,
  counterpartToken: KlineTokenRef | undefined,
  options?: { signal?: AbortSignal; baseUrl?: string },
): Promise<KlinePool | undefined> {
  const network = getChain(chainId).geckoNetwork;
  const chartAddress = normalizeGeckoAddress(chainId, chartToken);
  const counterpartAddress = normalizeGeckoAddress(chainId, counterpartToken);
  if (!network || !chartAddress || !counterpartAddress) return undefined;

  const queryAddresses = Array.from(new Set([chartAddress, counterpartAddress].map((address) => address.toLowerCase() as `0x${string}`)));
  const pools: unknown[] = [];
  const seenPools = new Set<string>();
  for (const queryAddress of queryAddresses) {
    const tokenPools = await fetchGeckoTokenPools(network, queryAddress, options);
    for (const pool of tokenPools) {
      const address = (pool as { attributes?: { address?: unknown } } | undefined)?.attributes?.address;
      const key = typeof address === 'string' ? address.toLowerCase() : '';
      if (key && seenPools.has(key)) continue;
      if (key) seenPools.add(key);
      pools.push(pool);
    }
  }

  for (const pool of pools) {
    const resolved = resolvePoolForPair(pool, chartAddress, counterpartAddress);
    if (resolved) return resolved;
  }
  return undefined;
}

export async function fetchGeckoKlineData(
  chainId: number,
  poolAddress: `0x${string}`,
  klineWindow: KlineWindow,
  options?: { signal?: AbortSignal; baseUrl?: string; chartToken?: 'base' | 'quote' },
): Promise<KlinePoint[]> {
  assertNotRateLimited();

  const network = getChain(chainId).geckoNetwork;
  if (!network) return [];

  const { timeframe, aggregate } = windowToGecko(klineWindow);
  const baseUrl = options?.baseUrl?.replace(/\/$/, '') || 'https://api.geckoterminal.com/api/v2';
  const url = new URL(
    `${baseUrl}/networks/${network}/pools/${poolAddress}/ohlcv/${timeframe}`,
    globalThis.location?.origin ?? 'http://localhost',
  );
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
