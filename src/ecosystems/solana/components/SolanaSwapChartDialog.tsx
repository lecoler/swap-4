import { useState } from 'preact/hooks';
import '../../../styles/dialog-extras.css';
import { SwapChartDialogView } from '../../../shared/components/swap';
import { DEFAULT_KLINE_WINDOW_INDEX } from '../../../shared/market/kline';
import { KLINE_WINDOWS } from '../domains/market/kline';
import { useSolanaKlineData } from '../domains/market/use-kline-data';
import type { SolanaToken } from '../domains/types';

type ChartSide = 'out' | 'in';

interface SolanaSwapChartDialogProps {
  open: boolean;
  tokenIn?: SolanaToken;
  tokenOut?: SolanaToken;
  onClose: () => void;
}

export function SolanaSwapChartDialog(props: SolanaSwapChartDialogProps) {
  const [windowIndex, setWindowIndex] = useState(DEFAULT_KLINE_WINDOW_INDEX);
  const [chartSide, setChartSide] = useState<ChartSide>('out');
  const chartToken = chartSide === 'out' ? props.tokenOut : props.tokenIn;
  const counterpartToken = chartSide === 'out' ? props.tokenIn : props.tokenOut;
  const chartPairLabel = `${chartToken?.symbol ?? '--'} / ${counterpartToken?.symbol ?? '--'}`;
  const { data, pool, loading, status, error } = useSolanaKlineData({
    enabled: props.open,
    window: KLINE_WINDOWS[windowIndex],
    tokenBase: chartToken ? { mint: chartToken.mint, symbol: chartToken.symbol } : undefined,
    tokenQuote: counterpartToken ? { mint: counterpartToken.mint, symbol: counterpartToken.symbol } : undefined,
  });

  return (
    <SwapChartDialogView
      open={props.open}
      windows={KLINE_WINDOWS}
      windowIndex={windowIndex}
      chartPairLabel={chartPairLabel}
      chartTokenSymbol={chartToken?.symbol}
      counterpartTokenSymbol={counterpartToken?.symbol}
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
