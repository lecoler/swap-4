import { getChain, ZERO_ADDRESS } from '../../config/chains';
import type { PreviewQuote, Token } from '../routefi/types';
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
}

export interface KlinePool {
  address: `0x${string}`;
  source: 'routefi' | 'geckoterminal';
  chartToken?: 'base' | 'quote';
}

export const KLINE_WINDOWS: KlineWindow[] = [
  { label: '1m', apiValue: 1 },
  { label: '15m', apiValue: 2 },
  { label: '1h', apiValue: 3 },
  { label: '1D', apiValue: 4 },
];

const wrappedNativeByChain: Record<number, `0x${string}`> = {
  1: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
  56: '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c',
  8453: '0x4200000000000000000000000000000000000006',
};

const poolKeys = new Set(['pairAddress', 'poolAddress', 'pool', 'pair', 'lpAddress']);
const nestedKeys = new Set(['route', 'routes', 'legs', 'branches', 'selectedRoute', 'poolInfo', 'poolInfos']);

function findPoolAddress(source: unknown): `0x${string}` | undefined {
  if (!source || typeof source !== 'object') return undefined;
  if (Array.isArray(source)) {
    for (const item of source) {
      const found = findPoolAddress(item);
      if (found) return found;
    }
    return undefined;
  }

  const record = source as Record<string, unknown>;
  for (const key of poolKeys) {
    if (isHexAddress(record[key])) return record[key];
  }
  for (const key of nestedKeys) {
    const found = findPoolAddress(record[key]);
    if (found) return found;
  }
  return undefined;
}

export function extractChartPoolAddress(preview: PreviewQuote | undefined): `0x${string}` | undefined {
  // RouteFi 文档暂未承诺 pool 字段；这里只读取显式池/交易对字段，不从 token path 猜测。
  return findPoolAddress(preview?.route);
}

function normalizeGeckoAddress(chainId: number, token: Token | undefined): `0x${string}` | undefined {
  if (!token) return undefined;
  if (token.address.toLowerCase() === ZERO_ADDRESS) return wrappedNativeByChain[chainId];
  return token.address;
}

function tokenIdAddress(id: string | undefined): string | undefined {
  const parts = id?.split('_');
  return parts?.[parts.length - 1]?.toLowerCase();
}

function windowToGecko(window: KlineWindow): { timeframe: 'minute' | 'hour' | 'day'; aggregate: number } {
  if (window.apiValue === 2) return { timeframe: 'minute', aggregate: 15 };
  if (window.apiValue === 3) return { timeframe: 'hour', aggregate: 1 };
  if (window.apiValue === 4) return { timeframe: 'day', aggregate: 1 };
  return { timeframe: 'minute', aggregate: 1 };
}

export async function findGeckoPoolForPair(
  chainId: number,
  chartToken: Token | undefined,
  counterpartToken: Token | undefined,
  options?: { signal?: AbortSignal; baseUrl?: string },
): Promise<KlinePool | undefined> {
  const network = getChain(chainId).geckoNetwork;
  const queryAddress = normalizeGeckoAddress(chainId, chartToken);
  const counterpart = normalizeGeckoAddress(chainId, counterpartToken);
  if (!network || !queryAddress) return undefined;

  const baseUrl = options?.baseUrl?.replace(/\/$/, '') || 'https://api.geckoterminal.com/api/v2';
  const url = new URL(`${baseUrl}/networks/${network}/tokens/${queryAddress}/pools`, globalThis.location?.origin ?? 'http://localhost');
  const response = await fetch(url, { method: 'GET', signal: options?.signal });
  const payload = await response.json();
  if (!response.ok || !Array.isArray(payload?.data)) return undefined;

  const counterpartAddress = counterpart?.toLowerCase();
  const matched =
    payload.data.find((item: Record<string, unknown>) => {
      if (!counterpartAddress) return true;
      const relationships = item.relationships as
        | { base_token?: { data?: { id?: string } }; quote_token?: { data?: { id?: string } } }
        | undefined;
      const base = tokenIdAddress(relationships?.base_token?.data?.id);
      const quote = tokenIdAddress(relationships?.quote_token?.data?.id);
      return base === counterpartAddress || quote === counterpartAddress;
    }) ?? payload.data[0];
  const address = (matched?.attributes as { address?: unknown } | undefined)?.address;
  if (!isHexAddress(address)) return undefined;
  const relationships = matched.relationships as
    | { base_token?: { data?: { id?: string } }; quote_token?: { data?: { id?: string } } }
    | undefined;
  const selectedAddress = queryAddress.toLowerCase();
  const base = tokenIdAddress(relationships?.base_token?.data?.id);
  const quote = tokenIdAddress(relationships?.quote_token?.data?.id);
  return {
    address,
    source: 'geckoterminal',
    chartToken: quote === selectedAddress && base !== selectedAddress ? 'quote' : 'base',
  };
}

export function resolveRouteFiKlinePool(preview: PreviewQuote | undefined): KlinePool | undefined {
  const address = extractChartPoolAddress(preview);
  return address ? { address, source: 'routefi' } : undefined;
}

export async function fetchKlineData(
  chainId: number,
  poolAddress: `0x${string}`,
  klineWindow: KlineWindow,
  options?: { signal?: AbortSignal; baseUrl?: string },
): Promise<KlinePoint[]> {
  const baseUrl = options?.baseUrl?.replace(/\/$/, '') || 'https://app.muskcloud.club';
  const url = new URL(`${baseUrl}/api/openapi/kcharts/getChart`, globalThis.location?.origin ?? 'http://localhost');
  url.searchParams.set('chainId', String(chainId));
  url.searchParams.set('pool', poolAddress);
  url.searchParams.set('timeframe', String(klineWindow.apiValue));

  const response = await fetch(url, { method: 'GET', signal: options?.signal });
  const payload = await response.json();
  if (!response.ok || payload?.code !== 200 || !Array.isArray(payload.data)) {
    throw new Error('KLINE_UNAVAILABLE');
  }

  return payload.data
    .map((item: Record<string, unknown>) => ({
      timestamp: Number(item.timestamp ?? item.time ?? 0),
      open: Number(item.O ?? item.open ?? 0),
      close: Number(item.C ?? item.close ?? 0),
      low: Number(item.L ?? item.low ?? 0),
      high: Number(item.H ?? item.high ?? 0),
      volume: Number(item.volume ?? 0),
    }))
    .filter((item: KlinePoint) => item.timestamp > 0 && item.open > 0 && item.close > 0 && item.low > 0 && item.high > 0)
    .sort((left: KlinePoint, right: KlinePoint) => left.timestamp - right.timestamp);
}

export async function fetchGeckoKlineData(
  chainId: number,
  poolAddress: `0x${string}`,
  klineWindow: KlineWindow,
  options?: { signal?: AbortSignal; baseUrl?: string; chartToken?: 'base' | 'quote' },
): Promise<KlinePoint[]> {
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
  url.searchParams.set('currency', 'usd');

  const response = await fetch(url, { method: 'GET', signal: options?.signal });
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
