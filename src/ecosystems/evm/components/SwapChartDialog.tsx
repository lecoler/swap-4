import { useState } from 'preact/hooks';
import '../../../styles/dialog-extras.css';
import { KLINE_WINDOWS } from '../domains/market/kline';
import { useKlineData } from '../domains/market/use-kline-data';
import type { Token } from '../domains/trading/types';
import { isCommonToken } from '../domains/tokens/common-tokens';
import { DEFAULT_KLINE_WINDOW_INDEX, resolveKlineChartToken } from '../../../shared/market/kline';
import { SwapChartDialogView } from '../../../shared/components/swap';

interface SwapChartDialogProps {
  open: boolean;
  chainId: number;
  tokenIn?: Token;
  tokenOut?: Token;
  onClose: () => void;
}

export function SwapChartDialog(props: SwapChartDialogProps) {
  const [windowIndex, setWindowIndex] = useState(DEFAULT_KLINE_WINDOW_INDEX);
  const chartToken = resolveKlineChartToken(props.tokenIn, props.tokenOut, isCommonToken);
  const { data, pool, loading, status, error } = useKlineData({
    enabled: props.open,
    chainId: props.chainId,
    window: KLINE_WINDOWS[windowIndex],
    token: chartToken,
  });

  return (
    <SwapChartDialogView
      open={props.open}
      windows={KLINE_WINDOWS}
      windowIndex={windowIndex}
      tokenSymbol={chartToken?.symbol}
      data={data}
      pool={pool}
      loading={loading}
      status={status}
      error={error}
      onWindow={setWindowIndex}
      onClose={props.onClose}
    />
  );
}
