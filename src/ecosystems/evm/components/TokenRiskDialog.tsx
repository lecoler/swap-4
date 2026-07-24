import { t } from '../../../shared/i18n';
import '../../../styles/dialog-extras.css';
import {
  RISK_INDICATOR_LABELS,
  type TokenRiskItem,
  type TokenRiskSourceSummary,
  type TokenRiskSummary,
} from '../domains/risk/token-risk-model';
import { isHoneypotRiskSupported } from '../domains/risk/risk-provider-support';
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

function formatTax(value: string | undefined, format: TokenRiskSourceSummary['taxFormat'] = 'fraction'): string {
  if (!value || value === '-') return '--';
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return value;
  const percent = format === 'percent' ? numeric : numeric <= 1 ? numeric * 100 : numeric;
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

function sourceLabel(source: TokenRiskSourceSummary): string {
  if (source.id === 'honeypot') return t('Honeypot');
  return t('GoPlus');
}

function sourceRiskLevel(source: TokenRiskSourceSummary, loading?: boolean): SwapRiskLevel {
  if (loading) return 'loading';
  if (source.status === 'error') return 'unknown';
  if (source.severity === 'critical') return 'high';
  if (source.severity === 'medium') return 'medium';
  return source.severity;
}

function sourceRiskLabel(source: TokenRiskSourceSummary, loading?: boolean): string {
  if (loading) return t('Checking');
  return t(RISK_INDICATOR_LABELS[source.status === 'error' ? 'unknown' : source.severity]);
}

function defaultLoadingSources(honeypotSupported: boolean): TokenRiskSourceSummary[] {
  const sources: TokenRiskSourceSummary[] = [
    { id: 'goplus', status: 'success', severity: 'unknown', flags: [], items: [] },
  ];
  if (honeypotSupported) {
    sources.push({ id: 'honeypot', status: 'success', severity: 'unknown', flags: [], items: [] });
  }
  return sources;
}

export function TokenRiskDialog(props: TokenRiskDialogProps) {
  const isNative = props.token?.address.toLowerCase() === ZERO_ADDRESS;
  const honeypotSupported = isHoneypotRiskSupported(props.token?.chainId);
  const level = riskLevel(props.risk, props.loading);
  const sources = (props.risk?.sources ?? (props.loading ? defaultLoadingSources(honeypotSupported) : []))
    .filter((source) => source.id !== 'honeypot' || honeypotSupported);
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
        ...sources.map((source) => ({
          id: source.id,
          sourceLabel: sourceLabel(source),
          level: sourceRiskLevel(source, props.loading && !props.risk),
          label: sourceRiskLabel(source, props.loading && !props.risk),
          status: props.loading && !props.risk ? 'loading' as const : source.status,
          buyTax: formatTax(source.buyTax, source.taxFormat),
          sellTax: formatTax(source.sellTax, source.taxFormat),
          totalHolders: source.totalHolders,
          risks: source.items.map(toRiskItemView),
          error: source.error,
        })),
      ]}
      onClose={props.onClose}
      onRefresh={props.onRefresh}
    />
  );
}
