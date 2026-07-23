import { getChain, ZERO_ADDRESS } from '../../config/chains';
import { loadEvmChainRegistration } from '../../config/chain-registry';
import { isHexAddress } from '../tokens/address-format';
export { KLINE_WINDOWS, type KlinePoint, type KlineWindow } from '../../../../shared/market/kline';
import type { KlinePoint, KlineWindow } from '../../../../shared/market/kline';

export interface KlineTokenRef {
  chainId?: number;
  address: `0x${string}`;
  symbol?: string;
}

export interface KlinePool {
  address: `0x${string}`;
  source: 'geckoterminal';
  chartToken: 'base' | 'quote';
  exactPair: boolean;
  baseTokenAddress?: `0x${string}`;
  quoteTokenAddress?: `0x${string}`;
  counterpartTokenAddress?: `0x${string}`;
  counterpartTokenSymbol?: string;
}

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
): Promise<{ pools: unknown[]; tokenSymbols: Map<string, string> }> {
  assertNotRateLimited();

  const baseUrl = options?.baseUrl?.replace(/\/$/, '') || 'https://api.geckoterminal.com/api/v2';
  const pools: unknown[] = [];
  const tokenSymbols = new Map<string, string>();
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
    if (Array.isArray(payload.included)) {
      for (const resource of payload.included) {
        const token = resource as {
          id?: unknown;
          type?: unknown;
          attributes?: { symbol?: unknown };
        };
        const address = typeof token.id === 'string' ? tokenIdAddress(token.id) : undefined;
        const symbol = token.attributes?.symbol;
        if (token.type === 'token' && address && typeof symbol === 'string' && symbol.trim()) {
          tokenSymbols.set(address.toLowerCase(), symbol.trim());
        }
      }
    }
    if (payload.data.length === 0 || !shouldFetchNextPoolsPage(payload, page)) break;
  }
  return { pools, tokenSymbols };
}

function resolvePool(
  rawPool: unknown,
  chartAddress: `0x${string}`,
  tokenSymbols: Map<string, string>,
  counterpartAddress?: `0x${string}`,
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
  const base = baseTokenAddress.toLowerCase();
  const quote = quoteTokenAddress.toLowerCase();
  const chartToken = base === chart ? 'base' : quote === chart ? 'quote' : undefined;
  if (!chartToken) return undefined;
  const actualCounterpartAddress = chartToken === 'base' ? quoteTokenAddress : baseTokenAddress;
  const exactPair = counterpartAddress
    ? actualCounterpartAddress.toLowerCase() === counterpartAddress.toLowerCase()
    : false;
  if (counterpartAddress && !exactPair) return undefined;

  return {
    address,
    source: 'geckoterminal',
    chartToken,
    exactPair,
    baseTokenAddress,
    quoteTokenAddress,
    counterpartTokenAddress: actualCounterpartAddress,
    counterpartTokenSymbol: tokenSymbols.get(actualCounterpartAddress.toLowerCase()),
  };
}

export async function findGeckoPoolForPair(
  chainId: number,
  chartToken: KlineTokenRef | undefined,
  counterpartToken: KlineTokenRef | undefined,
  options?: { signal?: AbortSignal; baseUrl?: string },
): Promise<KlinePool | undefined> {
  const network = getChain(chainId).geckoNetwork;
  const marketFallback = (await loadEvmChainRegistration(chainId)).core.capabilities.marketFallback;
  const chartAddress = normalizeGeckoAddress(chainId, chartToken);
  const counterpartAddress = normalizeGeckoAddress(chainId, counterpartToken);
  if (!network || !chartAddress || !counterpartAddress) return undefined;

  const queryAddresses = Array.from(new Set([chartAddress, counterpartAddress].map((address) => address.toLowerCase() as `0x${string}`)));
  const seenPools = new Set<string>();
  let baseFallback: KlinePool | undefined;
  for (const queryAddress of queryAddresses) {
    const result = await fetchGeckoTokenPools(network, queryAddress, options);
    for (const pool of result.pools) {
      const address = (pool as { attributes?: { address?: unknown } } | undefined)?.attributes?.address;
      const key = typeof address === 'string' ? address.toLowerCase() : '';
      if (key && seenPools.has(key)) continue;
      if (key) seenPools.add(key);

      const exactPool = resolvePool(pool, chartAddress, result.tokenSymbols, counterpartAddress);
      if (exactPool) return exactPool;
      if (marketFallback === 'highest-volume' && !baseFallback) {
        baseFallback = resolvePool(pool, chartAddress, result.tokenSymbols);
      }
    }
    // Base 上若图表代币的前两页没有所选直接池，立即采用其最高成交量池，
    // 避免再扫描高流动性对手币并额外消耗 GeckoTerminal 限流额度。
    if (marketFallback === 'highest-volume' && baseFallback) return baseFallback;
  }
  return baseFallback;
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
