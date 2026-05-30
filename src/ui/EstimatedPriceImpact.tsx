import type { ValuationResult } from '../market/usd-valuation';

export function EstimatedPriceImpact({ valuation }: { valuation?: ValuationResult }) {
  const bps = valuation?.estimatedImpactBps;
  const text = bps === undefined ? '--' : `${(bps / 100).toFixed(2)}%`;
  return (
    <div class="detail-row">
      <span>预估价格影响</span>
      <strong>{text}</strong>
    </div>
  );
}
