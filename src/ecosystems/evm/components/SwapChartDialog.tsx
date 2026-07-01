import { useState } from 'preact/hooks';
import { KLINE_WINDOWS, type KlinePoint } from '../domains/market/kline';
import { useKlineData } from '../domains/market/use-kline-data';
import type { Token } from '../domains/routefi/types';
import { formatDisplayNumber } from '../../../shared/format/number';
import { t } from '../../../shared/i18n';
import { BaseDialog } from './BaseDialog';

type ChartSide = 'out' | 'in';

interface SwapChartDialogProps {
  open: boolean;
  chainId: number;
  tokenIn?: Token;
  tokenOut?: Token;
  onClose: () => void;
}

const DEFAULT_KLINE_WINDOW_INDEX = Math.max(0, KLINE_WINDOWS.findIndex((item) => item.label === '15m'));

function formatPrice(value: number | undefined): string {
  if (value === undefined || Number.isNaN(value) || !Number.isFinite(value)) return '--';
  return formatDisplayNumber(value, 6) ?? '--';
}

function formatAxisTime(timestamp: number): string {
  const date = new Date(timestamp * 1000);
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function priceStats(data: KlinePoint[]) {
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

function CandleChart({ data }: { data: KlinePoint[] }) {
  const visible = data.slice(-60);
  const prices = visible.reduce<number[]>((next, item) => {
    next.push(item.low, item.high);
    return next;
  }, []);
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  const latest = visible[visible.length - 1];
  const lowPoint = visible.reduce((lowest, item) => (item.low < lowest.low ? item : lowest), visible[0]);
  const highPoint = visible.reduce((highest, item) => (item.high > highest.high ? item : highest), visible[0]);
  const span = max - min || 1;
  const width = 720;
  const height = 360;
  const plot = { left: 8, top: 18, right: 58, bottom: 34 };
  const plotWidth = width - plot.left - plot.right;
  const plotHeight = height - plot.top - plot.bottom;
  const step = plotWidth / Math.max(visible.length, 1);
  const candleWidth = Math.max(3, Math.min(8, step * 0.48));
  const y = (value: number) => plot.top + plotHeight - ((value - min) / span) * plotHeight;
  const xAt = (index: number) => plot.left + index * step + step / 2;
  const yTicks = Array.from({ length: 5 }, (_, index) => max - (span / 4) * index);
  const xTickIndexes = Array.from(new Set([0, 15, 30, 45, visible.length - 1].filter((index) => index >= 0 && index < visible.length)));
  const currentY = y(latest.close);
  const highIndex = visible.indexOf(highPoint);
  const lowIndex = visible.indexOf(lowPoint);

  return (
    <svg class="kline-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={t('K-Line')}>
      <rect class="kline-bg" x="0" y="0" width={width} height={height} />
      {yTicks.map((tick) => (
        <g key={tick}>
          <line class="kline-grid" x1={plot.left} x2={width - plot.right} y1={y(tick)} y2={y(tick)} />
          <text class="kline-axis-label" x={width - plot.right + 8} y={y(tick) + 4}>
            {formatPrice(tick)}
          </text>
        </g>
      ))}
      <line class="kline-axis" x1={plot.left} x2={width - plot.right} y1={height - plot.bottom} y2={height - plot.bottom} />
      <line class="kline-axis" x1={width - plot.right} x2={width - plot.right} y1={plot.top} y2={height - plot.bottom} />
      {xTickIndexes.map((index) => (
        <text class="kline-axis-label" x={xAt(index)} y={height - 10} text-anchor="middle" key={index}>
          {formatAxisTime(visible[index].timestamp)}
        </text>
      ))}
      <line class="kline-current-line" x1={plot.left} x2={width - plot.right} y1={currentY} y2={currentY} />
      <text class="kline-current-label" x={width - plot.right + 4} y={currentY + 4}>
        {formatPrice(latest.close)}
      </text>
      {visible.map((item, index) => {
        const x = xAt(index);
        const up = item.close >= item.open;
        const bodyY = Math.min(y(item.open), y(item.close));
        const bodyHeight = Math.max(2, Math.abs(y(item.open) - y(item.close)));
        return (
          <g class={up ? 'kline-candle-up' : 'kline-candle-down'} key={`${item.timestamp}-${index}`}>
            <line x1={x} x2={x} y1={y(item.high)} y2={y(item.low)} />
            <rect x={x - candleWidth / 2} y={bodyY} width={candleWidth} height={bodyHeight} rx="1" />
          </g>
        );
      })}
      <g class="kline-extreme">
        <line x1={xAt(highIndex)} x2={xAt(highIndex) + 14} y1={y(highPoint.high)} y2={y(highPoint.high)} />
        <text x={xAt(highIndex) + 18} y={y(highPoint.high) + 4}>
          {formatPrice(highPoint.high)}
        </text>
      </g>
      <g class="kline-extreme">
        <line x1={xAt(lowIndex)} x2={xAt(lowIndex) + 14} y1={y(lowPoint.low)} y2={y(lowPoint.low)} />
        <text x={xAt(lowIndex) + 18} y={y(lowPoint.low) + 4}>
          {formatPrice(lowPoint.low)}
        </text>
      </g>
    </svg>
  );
}

export function SwapChartDialog(props: SwapChartDialogProps) {
  const [windowIndex, setWindowIndex] = useState(DEFAULT_KLINE_WINDOW_INDEX);
  const [chartSide, setChartSide] = useState<ChartSide>('out');
  const chartToken = chartSide === 'out' ? props.tokenOut : props.tokenIn;
  const counterpartToken = chartSide === 'out' ? props.tokenIn : props.tokenOut;
  const chartPairLabel = `${chartToken?.symbol ?? '--'} / ${counterpartToken?.symbol ?? '--'}`;
  const { data, pool, loading, status, error } = useKlineData({
    enabled: props.open,
    chainId: props.chainId,
    window: KLINE_WINDOWS[windowIndex],
    tokenBase: chartToken,
    tokenQuote: counterpartToken,
  });
  const stats = priceStats(data);

  return (
    <BaseDialog
      open={props.open}
      title={t('K-Line')}
      closeLabel={t('Close K-line chart')}
      panelClassName="chart-dialog"
      onClose={props.onClose}
    >
      <div class="chart-headline">
        <div>
          <span class="chart-pair-line">
            <strong>{chartPairLabel}</strong>
            <button
              class="chart-switch-button"
              type="button"
              aria-label={t('Switch chart token')}
              onClick={() => setChartSide(chartSide === 'out' ? 'in' : 'out')}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <path d="M4 8h12" />
                <path d="M12.5 4.5 16 8l-3.5 3.5" />
                <path d="M20 16H8" />
                <path d="M11.5 12.5 8 16l3.5 3.5" />
              </svg>
            </button>
          </span>
          <span>{`1 ${chartToken?.symbol ?? '--'} = ${formatPrice(stats?.current)} ${counterpartToken?.symbol ?? '--'}`}</span>
        </div>
        <div class="chart-stats">
          <span>{t('Current')}: {formatPrice(stats?.current)}</span>
          <span>{t('Low')}: {formatPrice(stats?.low)}</span>
          <span>{t('High')}: {formatPrice(stats?.high)}</span>
        </div>
      </div>
      <div class="chart-window-row">
        {KLINE_WINDOWS.map((item, index) => (
          <button
            class={`chart-window${index === windowIndex ? ' active' : ''}`}
            type="button"
            key={item.label}
            onClick={() => setWindowIndex(index)}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div class="chart-stage">
        {loading ? (
          <div class="chart-state">{t('Loading K-line data')}</div>
        ) : status === 'not-found' ? (
          <div class="chart-state">{t('No pool found for this trading pair')}</div>
        ) : error ? (
          <div class="chart-state">
            {error === 'GECKOTERMINAL_RATE_LIMITED' ? t('Too many requests. Try again later.') : t('Failed to load K-line data')}
          </div>
        ) : !pool ? (
          <div class="chart-state">{t('No pool found for this trading pair')}</div>
        ) : data.length ? (
          <CandleChart data={data} />
        ) : (
          <div class="chart-state">{t('No K-line data yet')}</div>
        )}
      </div>
    </BaseDialog>
  );
}
