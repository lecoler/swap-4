import { t } from '../shared/i18n';
import type { TokenRiskSummary } from '../domains/risk/token-risk';

interface RiskIndicatorProps {
  risk?: TokenRiskSummary;
  loading?: boolean;
  onClick?: () => void;
}

function severityLabel(risk?: TokenRiskSummary, loading?: boolean): string {
  if (loading) return t('risk.indicator.loading');
  return t(`risk.indicator.${risk?.severity ?? 'unknown'}`);
}

export function RiskIndicator(props: RiskIndicatorProps) {
  const severity = props.loading ? 'loading' : (props.risk?.severity ?? 'unknown');
  const label = severityLabel(props.risk, props.loading);

  return (
    <button
      class={`risk-indicator risk-indicator-${severity}`}
      type="button"
      aria-label={label}
      disabled={!props.onClick}
      onClick={props.onClick}
    >
      <span class="risk-indicator-icon" aria-hidden="true" />
      <span>{label}</span>
    </button>
  );
}
