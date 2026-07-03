import { t } from '../../../shared/i18n';
import '../../../styles/dialog-extras.css';
import { RISK_INDICATOR_LABELS, type TokenRiskItem, type TokenRiskSummary } from '../domains/risk/token-risk';
import type { Token } from '../domains/routefi/types';
import { compactAddress } from '../domains/tokens/address-format';
import { ZERO_ADDRESS } from '../config/chains';
import { TokenRiskComparisonDialogView, type SwapRiskLevel, type TokenRiskItemView } from '../../../shared/components/swap';
import { TokenAvatar } from './TokenAvatar';

interface TokenRiskDialogProps {
  open: boolean;
  token?: Token;
  risk?: TokenRiskSummary;
  loading?: boolean;
  onClose: () => void;
  onRefresh?: () => void;
}

function formatTax(value: string | undefined): string {
  if (!value || value === '-') return '--';
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return value;
  const percent = numeric <= 1 ? numeric * 100 : numeric;
  return `${percent.toLocaleString(undefined, { maximumFractionDigits: 2 })}%`;
}

function riskValue(value: string): string {
  if (value === 'yes') return t('Yes');
  if (value === 'no') return t('No');
  if (!value || value === '-') return t('-');
  return value;
}

function riskLevel(risk: TokenRiskSummary | undefined, loading?: boolean): SwapRiskLevel {
  if (loading) return 'loading';
  if (!risk) return 'unknown';
  if (risk.severity === 'critical') return 'high';
  if (risk.severity === 'medium') return 'medium';
  return risk.severity;
}

function toRiskItemView(item: TokenRiskItem): TokenRiskItemView {
  return {
    id: item.key,
    level: item.status === 'danger' ? 'danger' : item.status === 'warning' ? 'warn' : 'safe',
    label: t(item.labelKey),
    value: riskValue(item.value),
    description: t(item.descriptionKey),
  };
}

export function TokenRiskDialog(props: TokenRiskDialogProps) {
  const isNative = props.token?.address.toLowerCase() === ZERO_ADDRESS;
  const level = riskLevel(props.risk, props.loading);
  return (
    <TokenRiskComparisonDialogView
      open={props.open}
      token={
        props.token
          ? {
              symbol: props.token.symbol,
              address: props.token.address,
              compactAddress: compactAddress(props.token.address),
              avatar: <TokenAvatar token={props.token} size="md" />,
            }
          : undefined
      }
      level={level}
      label={t(RISK_INDICATOR_LABELS[props.loading ? 'loading' : (props.risk?.severity ?? 'unknown')])}
      loading={props.loading}
      nativeMessage={isNative ? t('Native token, no ERC20 contract risk.') : undefined}
      sources={[
        {
          id: 'goplus',
          sourceLabel: t('GoPlus'),
          level,
          label: t(RISK_INDICATOR_LABELS[props.loading ? 'loading' : (props.risk?.severity ?? 'unknown')]),
          status: props.loading ? 'loading' : 'success',
          buyTax: formatTax(props.risk?.buyTax),
          sellTax: formatTax(props.risk?.sellTax),
          risks: props.risk?.items.map(toRiskItemView) ?? [],
        },
      ]}
      onClose={props.onClose}
      onRefresh={props.onRefresh}
    />
  );
}
