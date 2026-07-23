import { useState } from 'preact/hooks';
import '../../../styles/dialog-extras.css';
import { KLINE_WINDOWS } from '../domains/market/kline';
import { useKlineData } from '../domains/market/use-kline-data';
import type { Token } from '../domains/routefi/types';
import { DEFAULT_KLINE_WINDOW_INDEX } from '../../../shared/market/kline';
import { SwapChartDialogView } from '../../../shared/components/swap';

type ChartSide = 'out' | 'in';

interface SwapChartDialogProps {
  open: boolean;
  chainId: number;
  tokenIn?: Token;
  tokenOut?: Token;
  onClose: () => void;
}

export function SwapChartDialog(props: SwapChartDialogProps) {
  const [windowIndex, setWindowIndex] = useState(DEFAULT_KLINE_WINDOW_INDEX);
  const [chartSide, setChartSide] = useState<ChartSide>('out');
  const chartToken = chartSide === 'out' ? props.tokenOut : props.tokenIn;
  const counterpartToken = chartSide === 'out' ? props.tokenIn : props.tokenOut;
  const { data, pool, loading, status, error } = useKlineData({
    enabled: props.open,
    chainId: props.chainId,
    window: KLINE_WINDOWS[windowIndex],
    tokenBase: chartToken,
    tokenQuote: counterpartToken,
  });
  const displayedCounterpartSymbol = pool && !pool.exactPair
    ? pool.counterpartTokenSymbol ?? '???'
    : counterpartToken?.symbol ?? '--';
  const chartPairLabel = `${chartToken?.symbol ?? '--'} / ${displayedCounterpartSymbol}`;

  return (
    <SwapChartDialogView
      open={props.open}
      windows={KLINE_WINDOWS}
      windowIndex={windowIndex}
      chartPairLabel={chartPairLabel}
      chartTokenSymbol={chartToken?.symbol}
      counterpartTokenSymbol={displayedCounterpartSymbol}
      data={data}
      pool={pool}
      loading={loading}
      status={status}
      error={error}
      onWindow={setWindowIndex}
      onSwitchToken={() => setChartSide(chartSide === 'out' ? 'in' : 'out')}
      onClose={props.onClose}
    />
  );
}
