import type { Token } from '../routefi/types';
import type { ValuationResult } from '../market/usd-valuation';
import type { TokenRiskSummary } from '../risk/token-risk';
import type { SwapStatus } from '../swap/swap-machine';
import { t } from '../i18n';
import { AmountBox } from './AmountBox';
import { ErrorBanner } from './ErrorBanner';
import { TxProgress } from './TxProgress';
import { RiskStatusCard } from './RiskStatusCard';

interface SwapPanelProps {
  tokenIn?: Token;
  tokenOut?: Token;
  payAmount: string;
  receiveAmount: string;
  payBalance?: string;
  receiveBalance?: string;
  payLoading?: boolean;
  receiveLoading?: boolean;
  status: SwapStatus;
  error?: string;
  valuation?: ValuationResult;
  risk?: TokenRiskSummary;
  txStatus?: string;
  txHash?: string;
  onPayAmount: (value: string) => void;
  onReceiveAmount: (value: string) => void;
  onSelectPayToken: () => void;
  onSelectReceiveToken: () => void;
  onSwitchTokens: () => void;
  onSettings: () => void;
  onQuickAmount: (percent: number) => void;
  onSubmit: () => void;
}

function buttonText(status: SwapStatus): string {
  if (status === 'finalLoading') return t('swap.submitFinalLoading');
  if (status === 'needApprove') return t('swap.submitNeedApprove');
  if (status === 'readyToSwap') return t('swap.submitReady');
  return t('swap.submit');
}

export function SwapPanel(props: SwapPanelProps) {
  return (
    <section class="swap-panel">
      <div class="panel-header">
        <button class="tab" type="button">
          {t('swap.title')}
        </button>
        <button class="icon-button" type="button" aria-label={t('swap.settings')} onClick={props.onSettings}>
          ⚙
        </button>
      </div>
      <AmountBox
        label={t('swap.pay')}
        amount={props.payAmount}
        token={props.tokenIn}
        balance={props.payBalance}
        usd={props.valuation?.amountInUsd}
        loading={props.payLoading}
        onAmount={props.onPayAmount}
        onToken={props.onSelectPayToken}
        onQuick={props.onQuickAmount}
      />
      <div class="switch-row">
        <button class="icon-button switch-button" type="button" aria-label={t('swap.switchTokens')} onClick={props.onSwitchTokens}>
          ↓
        </button>
      </div>
      <AmountBox
        label={t('swap.receive')}
        amount={props.receiveAmount}
        token={props.tokenOut}
        balance={props.receiveBalance}
        usd={props.valuation?.amountOutUsd}
        loading={props.receiveLoading}
        onAmount={props.onReceiveAmount}
        onToken={props.onSelectReceiveToken}
      />
      <RiskStatusCard risk={props.risk} />
      <button
        class="swap-cta"
        type="button"
        aria-label={t('swap.submitAria')}
        disabled={props.status === 'finalLoading'}
        onClick={props.onSubmit}
      >
        {buttonText(props.status)}
      </button>
      <ErrorBanner message={props.error} />
      <TxProgress status={props.txStatus} hash={props.txHash} />
    </section>
  );
}
