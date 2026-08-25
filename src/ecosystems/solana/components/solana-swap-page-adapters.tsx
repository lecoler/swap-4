import { SOLANA_CHAIN_ICON_SRC } from '../../../config/networks';
import { TokenAvatarView } from '../../../shared/components/TokenAvatarView';
import type { SwapRiskView, SwapTokenView } from '../../../shared/components/swap';
import { t } from '../../../shared/i18n';
import type { SolanaRiskComparison, SolanaRiskSourceReport, SolanaRiskSummary } from '../domains/risk';
import type { SolanaToken } from '../domains/types';

function SolanaTokenAvatar(props: { token?: SolanaToken; size?: 'sm' | 'md' }) {
  return <TokenAvatarView symbol={props.token?.symbol ?? ''} logoUrl={props.token?.logoUrl} chainSrc={SOLANA_CHAIN_ICON_SRC} size={props.size} />;
}

export function toSolanaSwapTokenView(token: SolanaToken | undefined): SwapTokenView | undefined {
  if (!token) return undefined;
  return {
    id: token.id,
    symbol: token.symbol,
    decimals: token.decimals,
    name: token.name,
    logoUrl: token.logoUrl,
    avatar: <SolanaTokenAvatar token={token} size="sm" />,
    addressLabel: token.isNative ? 'Native SOL' : token.mint,
    chainBadge: 'SOL',
    imported: token.imported,
  };
}

function summarizeSolanaRiskSourceLite(report: SolanaRiskSourceReport): SolanaRiskSummary {
  if (report.status === 'error') return { level: 'unknown', label: 'Unknown' };
  if (report.rugged) return { level: 'high', label: 'High risk' };
  if (report.risks.some((risk) => risk.level === 'danger')) return { level: 'high', label: 'High risk' };
  if (report.risks.some((risk) => risk.level === 'warn')) return { level: 'medium', label: 'Medium risk' };
  if (report.scoreNormalised !== undefined) {
    if (report.scoreNormalised >= 70) return { level: 'high', label: 'High risk' };
    if (report.scoreNormalised >= 40) return { level: 'medium', label: 'Medium risk' };
  }
  return { level: 'low', label: 'Low risk' };
}

function summarizeSolanaRiskComparisonLite(comparison: SolanaRiskComparison): SolanaRiskSummary {
  const levels = comparison.reports.map((report) => summarizeSolanaRiskSourceLite(report).level);
  if (levels.includes('high')) return { level: 'high', label: 'High risk' };
  if (levels.includes('medium')) return { level: 'medium', label: 'Medium risk' };
  if (levels.includes('low')) return { level: 'low', label: 'Low risk' };
  return { level: 'unknown', label: 'Unknown' };
}

function formatRiskLevel(summary: SolanaRiskSummary | undefined, loading?: boolean): SwapRiskView {
  if (loading) return { level: 'loading', label: t('Risk Check'), loading: true };
  if (!summary) return { level: 'unknown', label: t('Risk Check') };
  return { level: summary.level, label: t('Risk Check') };
}

export function toSolanaRiskView(comparison: SolanaRiskComparison | undefined, loading?: boolean): SwapRiskView | undefined {
  if (loading) return formatRiskLevel(undefined, true);
  if (!comparison) return undefined;
  return formatRiskLevel(summarizeSolanaRiskComparisonLite(comparison));
}
