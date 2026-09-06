import { summarizeSolanaRiskComparison } from '../domains/risk-summary';
export { SolanaTokenAvatar, toSolanaSwapTokenView } from './solana-token-view';
import type { SwapRiskView } from '../../../shared/components/swap';
import { t } from '../../../shared/i18n';
import type { SolanaRiskComparison, SolanaRiskSummary } from '../domains/risk';

function formatRiskLevel(summary: SolanaRiskSummary | undefined, loading?: boolean): SwapRiskView {
  if (loading) return { level: 'loading', label: t('Risk Check'), loading: true };
  if (!summary) return { level: 'unknown', label: t('Risk Check') };
  return { level: summary.level, label: t('Risk Check') };
}

export function toSolanaRiskView(comparison: SolanaRiskComparison | undefined, loading?: boolean): SwapRiskView | undefined {
  if (loading) return formatRiskLevel(undefined, true);
  if (!comparison) return undefined;
  return formatRiskLevel(summarizeSolanaRiskComparison(comparison));
}
