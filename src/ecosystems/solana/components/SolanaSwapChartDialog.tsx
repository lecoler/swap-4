import { useState } from 'preact/hooks';
import '../../../styles/dialog-extras.css';
import { SwapChartDialogView } from '../../../shared/components/swap';
import { DEFAULT_KLINE_WINDOW_INDEX, resolveKlineChartToken } from '../../../shared/market/kline';
import { KLINE_WINDOWS } from '../domains/market/kline';
import { useSolanaKlineData } from '../domains/market/use-kline-data';
import { isSolanaCommonToken } from '../domains/token-list';
import type { SolanaToken } from '../domains/types';

interface SolanaSwapChartDialogProps {
  open: boolean;
  tokenIn?: SolanaToken;
  tokenOut?: SolanaToken;
  onClose: () => void;
}

function isCommonChartToken(token: SolanaToken): boolean {
  return isSolanaCommonToken(token.mint);
}

export function SolanaSwapChartDialog(props: SolanaSwapChartDialogProps) {
  const [windowIndex, setWindowIndex] = useState(DEFAULT_KLINE_WINDOW_INDEX);
  const chartToken = resolveKlineChartToken(props.tokenIn, props.tokenOut, isCommonChartToken);
  const { data, pool, loading, status, error } = useSolanaKlineData({
    enabled: props.open,
    window: KLINE_WINDOWS[windowIndex],
    token: chartToken ? { mint: chartToken.mint, symbol: chartToken.symbol } : undefined,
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
