import { t } from '../../../shared/i18n';
import { RISK_INDICATOR_LABELS, type TokenRiskSummary } from '../domains/risk/token-risk-model';
import { RiskIndicatorView, type SwapRiskLevel } from '../../../shared/components/swap/RiskIndicatorView';

interface RiskIndicatorProps {
  risk?: TokenRiskSummary;
  loading?: boolean;
  onClick?: () => void;
}

function severityLabel(risk?: TokenRiskSummary, loading?: boolean): string {
  const severity = loading ? 'loading' : (risk?.severity ?? 'unknown');
  return t(RISK_INDICATOR_LABELS[severity]);
}

export function RiskIndicator(props: RiskIndicatorProps) {
  const severity = props.loading ? 'loading' : (props.risk?.severity ?? 'unknown');
  const label = severityLabel(props.risk, props.loading);

  return <RiskIndicatorView level={(severity === 'critical' ? 'high' : severity) as SwapRiskLevel} label={label} onClick={props.onClick} />;
}
