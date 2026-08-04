import { formatDisplayNumber } from '../format/number';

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

export interface KlinePoolView {
  address: string;
  source: 'geckoterminal';
  chartToken?: 'base' | 'quote';
}

export type KlineDataStatus = 'idle' | 'loading' | 'ready' | 'empty' | 'not-found' | 'error';

export interface KlinePriceStats {
  current: number;
  low: number;
  high: number;
}

export const KLINE_WINDOWS: KlineWindow[] = [
  { label: '5m', apiValue: 5, geckoTimeframe: 'minute', geckoAggregate: 5 },
  { label: '15m', apiValue: 15, geckoTimeframe: 'minute', geckoAggregate: 15 },
  { label: '1h', apiValue: 60, geckoTimeframe: 'hour', geckoAggregate: 1 },
  { label: '4h', apiValue: 240, geckoTimeframe: 'hour', geckoAggregate: 4 },
  { label: '1D', apiValue: 1440, geckoTimeframe: 'day', geckoAggregate: 1 },
];

export const DEFAULT_KLINE_WINDOW_INDEX = Math.max(0, KLINE_WINDOWS.findIndex((item) => item.label === '15m'));

export function formatKlinePrice(value: number | undefined): string {
  if (value === undefined || Number.isNaN(value) || !Number.isFinite(value)) return '--';
  return formatDisplayNumber(value, 6) ?? '--';
}

export function formatKlineUsdPrice(value: number | undefined): string {
  const formatted = formatKlinePrice(value);
  return formatted === '--' ? formatted : `$${formatted}`;
}

export function resolveKlineChartToken<T>(
  tokenIn: T | undefined,
  tokenOut: T | undefined,
  isCommonToken: (token: T) => boolean,
): T | undefined {
  if (tokenIn && !isCommonToken(tokenIn) && (!tokenOut || isCommonToken(tokenOut))) {
    return tokenIn;
  }
  return tokenOut ?? tokenIn;
}

export function formatKlineAxisTime(timestamp: number): string {
  const date = new Date(timestamp * 1000);
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

export function getKlinePriceStats(data: KlinePoint[]): KlinePriceStats | undefined {
  if (!data.length) return undefined;
  const latest = data[data.length - 1];
  let lowPoint = data[0];
  let highPoint = data[0];
  for (const item of data) {
    if (item.low < lowPoint.low) lowPoint = item;
    if (item.high > highPoint.high) highPoint = item;
  }
  return { current: latest.close, low: lowPoint.low, high: highPoint.high };
}
