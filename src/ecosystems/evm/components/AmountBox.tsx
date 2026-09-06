import type { Token } from '../domains/routefi/types';
import type { TokenRiskSummary } from '../domains/risk/token-risk-model';
import type { TokenBalanceActionView } from '../../../shared/components/swap/types';
import { TokenAmountField } from '../../../shared/components/swap/TokenAmountField';
import { formatUsdAmount } from '../../../shared/format/number';
import { t } from '../../../shared/i18n';
import { formatEvmTokenBalance } from '../domains/wallet/format-token-balance';
import { formatPriceImpactBps, getPriceImpactLevel } from '../domains/market/price-impact';
import { toSwapTokenView, toSwapRiskView } from './evm-token-view';

interface AmountBoxProps {
  label: string;
  name?: string;
  amount: string;
  token?: Token;
  balance?: string;
  usd?: number;
  priceImpactBps?: number;
  risk?: TokenRiskSummary;
  riskLoading?: boolean;
  loading?: boolean;
  readonly?: boolean;
  tokenSelectionDisabled?: boolean;
  balanceAction?: TokenBalanceActionView;
  onAmount: (value: string) => void;
  onIssue?: (invalid: boolean) => void;
  onToken: () => void;
  onOpenRisk?: () => void;
  onQuick?: (percent: number) => void;
}

export function AmountBox(props: AmountBoxProps) {
  return <TokenAmountField
    {...props}
    name={props.name ?? `amount-${props.label}`}
    token={toSwapTokenView(props.token)}
    tokenSelectionLabel={t('Select')}
    balance={props.balance === undefined ? '--' : formatEvmTokenBalance(props.balance) ?? '--'}
    usdText={props.amount.trim() ? formatUsdAmount(props.usd) : ''}
    priceImpactText={props.amount.trim() ? formatPriceImpactBps(props.priceImpactBps) : ''}
    priceImpactLevel={getPriceImpactLevel(props.priceImpactBps)}
    risk={toSwapRiskView(props.risk, props.riskLoading)}
  />;
}
