import '../../../styles/dialog-extras.css';
import { TokenRiskComparisonDialogView } from '../../../shared/components/swap';
import { t } from '../../../shared/i18n';
import { isNativeSolanaToken } from '../domains/address';
import type { SolanaRiskComparison } from '../domains/risk';
import { summarizeSolanaRiskComparison } from '../domains/risk';
import type { SolanaToken } from '../domains/types';
import { compactSolanaValue, SolanaTokenAvatar, solanaRiskFixedRows, solanaRiskLevelLabel, toSolanaRiskSourceView } from './solana-ui-adapters';

interface SolanaRiskDialogProps {
  open: boolean;
  token?: SolanaToken;
  comparison?: SolanaRiskComparison;
  loading?: boolean;
  onClose: () => void;
  onRefresh?: () => void;
}

export function SolanaRiskDialog(props: SolanaRiskDialogProps) {
  const summary = props.comparison ? summarizeSolanaRiskComparison(props.comparison) : undefined;
  const level = props.loading ? 'loading' : (summary?.level ?? 'unknown');
  return (
    <TokenRiskComparisonDialogView
      open={props.open}
      token={
        props.token
          ? {
              symbol: props.token.symbol,
              address: props.token.mint,
              compactAddress: compactSolanaValue(props.token.mint),
              avatar: <SolanaTokenAvatar token={props.token} size="md" />,
            }
          : undefined
      }
      level={level}
      label={props.loading ? t('Checking') : summary ? solanaRiskLevelLabel(summary.level) : t('Unchecked')}
      loading={props.loading}
      nativeMessage={props.token && isNativeSolanaToken(props.token.mint) ? t('Native token, no contract risk.') : undefined}
      sources={props.comparison?.reports.map(toSolanaRiskSourceView) ?? []}
      fixedRows={solanaRiskFixedRows()}
      onClose={props.onClose}
      onRefresh={props.onRefresh}
    />
  );
}
