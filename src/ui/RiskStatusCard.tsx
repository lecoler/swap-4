import { useState } from 'preact/hooks';
import type { TokenRiskSummary } from '../risk/token-risk';
import { t } from '../i18n';

export function RiskStatusCard({ risk }: { risk?: TokenRiskSummary }) {
  const [expanded, setExpanded] = useState(false);
  const severity = risk?.severity ?? 'unknown';
  const flags = risk?.flags ?? [t('risk.noData')];

  return (
    <section class={`risk-card risk-card-${severity}`}>
      <button
        class="risk-card-summary"
        type="button"
        aria-label={expanded ? t('risk.collapse') : t('risk.expand')}
        onClick={() => setExpanded((current) => !current)}
      >
        <span class="risk-card-icon" aria-hidden="true" />
        <span class="risk-card-copy">
          <strong>{t(`risk.${severity}`)}</strong>
          <span>{t('risk.source')}</span>
        </span>
        <span class={`risk-badge risk-${severity}`}>{severity}</span>
      </button>
      {expanded ? (
        <div class="risk-card-details">
          <div class="risk-row">
            <span class="muted">{t('risk.buyTax')}</span>
            <strong>{risk?.buyTax ?? '--'}</strong>
          </div>
          <div class="risk-row">
            <span class="muted">{t('risk.sellTax')}</span>
            <strong>{risk?.sellTax ?? '--'}</strong>
          </div>
          {flags.map((flag) => (
            <div class="risk-row" key={flag}>
              <span class="muted">{flag}</span>
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}
