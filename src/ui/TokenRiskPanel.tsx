import type { TokenRiskSummary } from '../risk/token-risk';

export function TokenRiskPanel({ risk }: { risk?: TokenRiskSummary }) {
  const severity = risk?.severity ?? 'unknown';
  return (
    <section class="side-panel">
      <div class="panel-header">
        <h3>风险检查</h3>
        <span class={`risk-badge risk-${severity}`}>{severity}</span>
      </div>
      <div class="detail-list">
        <div class="risk-row">
          <span class="muted">买入税</span>
          <strong>{risk?.buyTax ?? '--'}</strong>
        </div>
        <div class="risk-row">
          <span class="muted">卖出税</span>
          <strong>{risk?.sellTax ?? '--'}</strong>
        </div>
        {(risk?.flags ?? ['暂无第三方安全数据']).map((flag) => (
          <div class="risk-row" key={flag}>
            <span class="muted">{flag}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
