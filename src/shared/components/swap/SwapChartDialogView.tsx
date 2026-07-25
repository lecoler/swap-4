import { t } from '../../i18n';
import { BaseDialog } from '../BaseDialog';
import { BrandLoader } from '../BrandLoader';
import {
  formatKlineAxisTime,
  formatKlinePrice,
  getKlinePriceStats,
  type KlineDataStatus,
  type KlinePoint,
  type KlinePoolView,
  type KlineWindow,
} from '../../market/kline';

export interface SwapChartDialogViewProps {
  open: boolean;
  windows: KlineWindow[];
  windowIndex: number;
  chartPairLabel: string;
  chartTokenSymbol?: string;
  counterpartTokenSymbol?: string;
  data: KlinePoint[];
  pool?: KlinePoolView;
  loading?: boolean;
  status: KlineDataStatus;
  error?: string;
  onWindow: (index: number) => void;
  onSwitchToken: () => void;
  onClose: () => void;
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
            {formatKlinePrice(tick)}
          </text>
        </g>
      ))}
      <line class="kline-axis" x1={plot.left} x2={width - plot.right} y1={height - plot.bottom} y2={height - plot.bottom} />
      <line class="kline-axis" x1={width - plot.right} x2={width - plot.right} y1={plot.top} y2={height - plot.bottom} />
      {xTickIndexes.map((index) => (
        <text class="kline-axis-label" x={xAt(index)} y={height - 10} text-anchor="middle" key={index}>
          {formatKlineAxisTime(visible[index].timestamp)}
        </text>
      ))}
      <line class="kline-current-line" x1={plot.left} x2={width - plot.right} y1={currentY} y2={currentY} />
      <text class="kline-current-label" x={width - plot.right + 4} y={currentY + 4}>
        {formatKlinePrice(latest.close)}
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
          {formatKlinePrice(highPoint.high)}
        </text>
      </g>
      <g class="kline-extreme">
        <line x1={xAt(lowIndex)} x2={xAt(lowIndex) + 14} y1={y(lowPoint.low)} y2={y(lowPoint.low)} />
        <text x={xAt(lowIndex) + 18} y={y(lowPoint.low) + 4}>
          {formatKlinePrice(lowPoint.low)}
        </text>
      </g>
    </svg>
  );
}

export function SwapChartDialogView(props: SwapChartDialogViewProps) {
  const stats = getKlinePriceStats(props.data);
  const chartTokenSymbol = props.chartTokenSymbol ?? '--';
  const counterpartTokenSymbol = props.counterpartTokenSymbol ?? '--';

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
            <strong>{props.chartPairLabel}</strong>
            <button class="chart-switch-button" type="button" aria-label={t('Switch chart token')} onClick={props.onSwitchToken}>
              <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <path d="M4 8h12" />
                <path d="M12.5 4.5 16 8l-3.5 3.5" />
                <path d="M20 16H8" />
                <path d="M11.5 12.5 8 16l3.5 3.5" />
              </svg>
            </button>
          </span>
          <span>{`1 ${chartTokenSymbol} = ${formatKlinePrice(stats?.current)} ${counterpartTokenSymbol}`}</span>
        </div>
        <div class="chart-stats">
          <span>{t('Current')}: {formatKlinePrice(stats?.current)}</span>
          <span>{t('Low')}: {formatKlinePrice(stats?.low)}</span>
          <span>{t('High')}: {formatKlinePrice(stats?.high)}</span>
        </div>
      </div>
      <div class="chart-window-row">
        {props.windows.map((item, index) => (
          <button
            class={`chart-window${index === props.windowIndex ? ' active' : ''}`}
            type="button"
            key={item.label}
            aria-pressed={index === props.windowIndex}
            onClick={() => props.onWindow(index)}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div class="chart-stage">
        {props.loading ? (
          <div class="chart-state">
            <BrandLoader size={88} ariaLabel={t('Loading K-line data')} />
          </div>
        ) : props.status === 'not-found' ? (
          <div class="chart-state">{t('No pool found for this trading pair')}</div>
        ) : props.error ? (
          <div class="chart-state">
            {props.error === 'GECKOTERMINAL_RATE_LIMITED' ? t('Too many requests. Try again later.') : t('Failed to load K-line data')}
          </div>
        ) : !props.pool ? (
          <div class="chart-state">{t('No pool found for this trading pair')}</div>
        ) : props.data.length ? (
          <CandleChart data={props.data} />
        ) : (
          <div class="chart-state">{t('No K-line data yet')}</div>
        )}
      </div>
    </BaseDialog>
  );
}
