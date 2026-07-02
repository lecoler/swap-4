import type { ComponentChildren } from 'preact';
import { formatDisplayNumber } from '../../../shared/format/number';
import { t } from '../../../shared/i18n';
import { TokenAddressLineView } from '../../../shared/components/TokenAddressLineView';
import type { SwapRiskView, SwapTokenView, TokenRiskSourceView } from '../../../shared/components/swap';
import { SOL_NATIVE_TOKEN_ID } from '../domains/config';
import type { SolanaRiskComparison, SolanaRiskSourceReport, SolanaRiskSummary } from '../domains/risk';
import { summarizeSolanaRiskComparison, summarizeSolanaRiskSource } from '../domains/risk';
import type { SolanaToken } from '../domains/types';

export function compactSolanaValue(value: string, head = 4, tail = 4): string {
  if (value.length <= head + tail + 3) return value;
  return `${value.slice(0, head)}...${value.slice(-tail)}`;
}

export function SolanaTokenAvatar(props: { token?: SolanaToken; size?: 'sm' | 'md' }) {
  const size = props.size ?? 'md';
  return (
    <span class={`token-avatar ${size}`}>
      {props.token?.logoUrl ? (
        <img class="token-avatar-image" src={props.token.logoUrl} alt={props.token.symbol} />
      ) : (
        <span class="token-placeholder-icon" aria-hidden="true" />
      )}
      <img class="token-avatar-chain" src="/assets/chains/sol.png" alt="" />
    </span>
  );
}

export function solanaAddressLine(token: SolanaToken): ComponentChildren {
  return (
    <TokenAddressLineView
      address={token.mint}
      compactAddress={compactSolanaValue(token.mint)}
      nativeLabel="Native SOL"
      isNative={token.mint === SOL_NATIVE_TOKEN_ID || token.isNative}
    />
  );
}

export function toSolanaSwapTokenView(token: SolanaToken | undefined): SwapTokenView | undefined {
  if (!token) return undefined;
  return {
    id: token.id,
    symbol: token.symbol,
    name: token.name,
    logoUrl: token.logoUrl,
    avatar: <SolanaTokenAvatar token={token} size="md" />,
    addressLabel: token.isNative ? 'Native SOL' : token.mint,
    chainBadge: 'SOL',
    imported: token.imported,
  };
}

export function formatRiskLevel(summary: SolanaRiskSummary | undefined, loading?: boolean): SwapRiskView {
  if (loading) return { level: 'loading', label: t('Checking'), loading: true };
  if (!summary) return { level: 'unknown', label: t('Unchecked') };
  return { level: summary.level, label: solanaRiskLevelLabel(summary.level) };
}

export function solanaRiskLevelLabel(level: SolanaRiskSummary['level']): string {
  if (level === 'low') return t('Low risk');
  if (level === 'medium') return t('Medium risk');
  if (level === 'high') return t('High risk');
  return t('Unknown');
}

function sourceLabel(source: SolanaRiskSourceReport['source']): string {
  return source === 'rugcheck' ? 'RugCheck' : 'tokenSolanaSecurity2';
}

function formatPercent(value: number | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '--';
  return `${formatDisplayNumber(value, 4) ?? value}%`;
}

export function toSolanaRiskSourceView(report: SolanaRiskSourceReport): TokenRiskSourceView {
  const summary = summarizeSolanaRiskSource(report);
  return {
    id: report.source,
    sourceLabel: sourceLabel(report.source),
    level: report.status === 'error' ? 'unknown' : summary.level,
    label: report.status === 'error' ? t('Unknown') : solanaRiskLevelLabel(summary.level),
    status: report.status,
    risks: report.risks.map((risk, index) => ({
      id: `${report.source}-${risk.name}-${index}`,
      level: risk.level,
      label: risk.name,
      value: risk.value || '--',
    })),
    totalHolders: report.totalHolders === undefined ? undefined : formatDisplayNumber(report.totalHolders, 0),
    transferFee: report.transferFee
      ? {
          current: formatPercent(report.transferFee.current),
          next: formatPercent(report.transferFee.next),
          nextBlock: String(report.transferFee.nextBlock),
          showNext: report.transferFee.showNext,
        }
      : undefined,
    error: report.error,
  };
}

export function toSolanaRiskView(comparison: SolanaRiskComparison | undefined, loading?: boolean): SwapRiskView | undefined {
  if (loading) return formatRiskLevel(undefined, true);
  if (!comparison) return undefined;
  return formatRiskLevel(summarizeSolanaRiskComparison(comparison));
}
