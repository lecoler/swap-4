import { formatUsdAmount } from '../format/number';
import type { ValuationResult } from '../market/usd-valuation';

export function UsdValuation({ valuation }: { valuation?: ValuationResult }) {
  return (
    <>
      <div class="detail-row">
        <span>支付估值</span>
        <strong>{formatUsdAmount(valuation?.amountInUsd)}</strong>
      </div>
      <div class="detail-row">
        <span>接收估值</span>
        <strong>{formatUsdAmount(valuation?.amountOutUsd)}</strong>
      </div>
    </>
  );
}
