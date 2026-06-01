import type { PreviewQuote, Token } from '../routefi/types';
import type { ValuationResult } from '../market/usd-valuation';
import { unitsToDecimal, trimDecimal } from '../swap/amount';
import { EstimatedPriceImpact } from './EstimatedPriceImpact';
import { ProtocolSummary } from './ProtocolSummary';
import { UsdValuation } from './UsdValuation';

interface QuoteDetailsProps {
  preview?: PreviewQuote;
  stale?: boolean;
  statusMessage?: string;
  tokenIn?: Token;
  tokenOut?: Token;
  slippageBps: number;
  valuation?: ValuationResult;
}

export function QuoteDetails(props: QuoteDetailsProps) {
  const { preview, tokenIn, tokenOut } = props;
  const minReceived =
    preview?.amountOutMin && tokenOut
      ? `${trimDecimal(unitsToDecimal(preview.amountOutMin, tokenOut.decimals))} ${tokenOut.symbol}`
      : '--';
  const maxSpent =
    preview?.maxAmountIn && tokenIn
      ? `${trimDecimal(unitsToDecimal(preview.maxAmountIn, tokenIn.decimals))} ${tokenIn.symbol}`
      : '--';

  return (
    <section class="side-panel">
      <h2>交易明细</h2>
      {props.statusMessage ? <p class="muted">{props.statusMessage}</p> : null}
      {!props.statusMessage && props.stale ? <p class="muted">报价刷新中，等待最新报价后才可交易。</p> : null}
      <ProtocolSummary preview={preview} tokenIn={tokenIn} tokenOut={tokenOut} />
      <div class="detail-list" style={{ marginTop: '12px' }}>
        <div class="detail-row">
          <span>滑点</span>
          <strong>{(props.slippageBps / 100).toFixed(2)}%</strong>
        </div>
        <div class="detail-row">
          <span>最少收到</span>
          <strong>{minReceived}</strong>
        </div>
        <div class="detail-row">
          <span>最多支付</span>
          <strong>{maxSpent}</strong>
        </div>
        <EstimatedPriceImpact valuation={props.valuation} />
        <UsdValuation valuation={props.valuation} />
      </div>
    </section>
  );
}
