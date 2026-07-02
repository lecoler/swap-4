import { t } from '../../i18n';

export type SwapRiskLevel = 'unknown' | 'low' | 'medium' | 'high' | 'loading';

export interface RiskIndicatorViewProps {
  level?: SwapRiskLevel;
  label?: string;
  loading?: boolean;
  onClick?: () => void;
}

export function RiskIndicatorView(props: RiskIndicatorViewProps) {
  const level = props.loading ? 'loading' : (props.level ?? 'unknown');
  const label = props.label ?? (
    level === 'loading'
      ? t('Checking')
      : level === 'low'
        ? t('Low risk')
        : level === 'medium'
          ? t('Medium risk')
          : level === 'high'
            ? t('High risk')
            : t('Unknown')
  );

  return (
    <button
      class={`risk-indicator risk-indicator-${level}`}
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
