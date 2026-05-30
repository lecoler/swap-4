import type { ValuationResult } from '../market/usd-valuation';

function money(value?: number): string {
  if (value === undefined || Number.isNaN(value)) return '--';
  return `$${value.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
}

export function UsdValuation({ valuation }: { valuation?: ValuationResult }) {
  return (
    <>
      <div class="detail-row">
        <span>支付估值</span>
        <strong>{money(valuation?.amountInUsd)}</strong>
      </div>
      <div class="detail-row">
        <span>接收估值</span>
        <strong>{money(valuation?.amountOutUsd)}</strong>
      </div>
    </>
  );
}
