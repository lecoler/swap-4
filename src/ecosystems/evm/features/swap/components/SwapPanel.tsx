import { createLazyModuleLoader } from '../../../../../shared/async/lazy-module';
import { LazyContentFallback } from '../../../../../shared/components/LazyContentFallback';
import { toSwapTokenView, toSwapRiskView } from '../../../components/evm-token-view';
import type { ComponentChildren } from 'preact';
import type { Token } from '../../../domains/trading/types';
import type { ValuationResult } from '../../../domains/market/usd-valuation';
import type { TokenRiskSummary } from '../../../domains/risk/token-risk-model';
import type {
  QuoteActionSnapshot,
  SwapCtaWarningReason,
} from '../tx/swap-action-model';
import type { SubmitAttemptPhase } from '../tx/swap-submit-attempt';
import { t } from '../../../../../shared/i18n';
import { formatUsdAmount } from '../../../../../shared/format/number';
import { limitSignificantFractionDigits } from '../../../../../shared/amount-input';
import { SwapPanelView } from '../../../../../shared/components/swap/SwapPanelView';
import type {
  TokenBalanceActionView,
} from '../../../../../shared/components/swap/types';
import {
  formatPriceImpactBps,
  getPriceImpactLevel,
  getPriceImpactRiskCardTone,
} from '../../../domains/market/price-impact';
import { useLazyComponentResource } from '../../../../../shared/hooks/useLazyComponent';
import { ConnectWalletButton } from '../../../../../shared/components/wallet/WalletActionButton';
import { Button } from '../../../../../shared/components/Button';
import type { SwapSubmitIntent } from '../tx/swap-submit-attempt';
import type { SwapApprovalUiState } from '../tx/swap-cta-model';
import { formatEvmTokenBalance } from '../../../domains/wallet/format-token-balance';

const loadSwapActions = /* @__PURE__ */ createLazyModuleLoader(() => import('./SwapActions').then((module) => module.default));

export interface SwapPanelProps {
  sourceId?: import('../../../domains/quotes/quote-source').QuoteSourceId;
  modeKey?: string;
  submitAction?: ComponentChildren;
  chainId: number;
  tokenIn?: Token;
  tokenOut?: Token;
  payAmount: string;
  receiveAmount: string;
  /** Only the auto-filled text field uses editable precision; actions keep the full amounts. */
  exactOutput?: boolean;
  payBalance?: string;
  receiveBalance?: string;
  payBalanceAction?: TokenBalanceActionView;
  receiveBalanceAction?: TokenBalanceActionView;
  /** `0` means the wallet is connected on another network. */
  walletConnected?: boolean | 0;
  payLoading?: boolean;
  receiveLoading?: boolean;
  receiveReadonly?: boolean;
  invalidInput?: boolean;
  quoteAction: QuoteActionSnapshot;
  error?: string;
  balanceReady?: boolean;
  allowanceReady?: boolean;
  gasPriceReady?: boolean;
  capabilityReady?: boolean;
  submitAttemptPhase?: SubmitAttemptPhase;
  submitIntent?: SwapSubmitIntent;
  approvalState?: SwapApprovalUiState;
  allowanceFlowEnabled?: boolean;
  gasSavingEnabled?: boolean;
  valuation?: ValuationResult;
  tokenInRisk?: TokenRiskSummary;
  tokenOutRisk?: TokenRiskSummary;
  tokenInRiskLoading?: boolean;
  tokenOutRiskLoading?: boolean;
  details?: ComponentChildren;
  recipientField?: ComponentChildren;
  recipientReady?: boolean;
  protectionBlocked?: boolean;
  showDetails?: boolean;
  submitText?: string;
  preserveSubmitTextOnWarning?: boolean;
  submitWarning?: SwapCtaWarningReason;
  onOpenChart?: () => void;
  onOpenHistory?: () => void;
  onToggleRanking?: () => void;
  rankingVisible?: boolean;
  onOpenRisk?: (side: 'in' | 'out') => void;
  onPayAmount: (value: string) => void;
  onReceiveAmount: (value: string) => void;
  onPayInputIssue?: (invalid: boolean) => void;
  onReceiveInputIssue?: (invalid: boolean) => void;
  onAmountIntent?: () => void;
  onSelectPayToken: () => void;
  onSelectReceiveToken: () => void;
  onTokenSelectorIntent?: () => void;
  onSwitchTokens: () => void;
  onSettings: () => void;
  onQuickAmount: (percent: number) => void;
  onSubmit: () => void;
  onResetApproval?: () => void;
  onApprove?: () => void;
}

function formatBalance(balance: string | undefined): string {
  return balance === undefined ? '--' : (formatEvmTokenBalance(balance) ?? '--');
}

export function SwapPanel(props: SwapPanelProps) {
  const valuation = props.valuation;
  const priceImpactBps = valuation?.estimatedImpactBps;
  const priceImpactRiskCardVisible = Boolean(getPriceImpactRiskCardTone(priceImpactBps));
  const actionsResource = useLazyComponentResource(
    props.walletConnected !== false || priceImpactRiskCardVisible,
    loadSwapActions,
  );
  const SwapActions = actionsResource.Component;
  const submitAction = props.submitAction ?? (props.walletConnected === false ? (
    <ConnectWalletButton
      presentation="swap"
      label={t('Please connect wallet first')}
      warning={props.submitWarning as boolean | undefined}
      onClick={props.onSubmit}
    />
  ) : SwapActions ? (
    <SwapActions panelProps={props} />
  ) : actionsResource.status === 'error' ? (
    <LazyContentFallback failed onRetry={actionsResource.retry} />
  ) : (
    <Button
      className="swap-cta"
      variant="primary"
      size="lg"
      block
      ariaLabel={t('Preparing trade')}
      disabled
      loading
    >
      {t('Preparing trade')}
    </Button>
  ));

  return (
    <SwapPanelView
      title={t('Swap tokens')}
      pay={{
        label: t('Pay'),
        name: 'swap-pay-amount',
        amount: props.exactOutput ? limitSignificantFractionDigits(props.payAmount) : props.payAmount,
        token: toSwapTokenView(props.tokenIn),
        balance: formatBalance(props.payBalance),
        balanceAction: props.payBalanceAction,
        usdText: props.payAmount.trim() ? formatUsdAmount(valuation?.amountInUsd) : undefined,
        risk: toSwapRiskView(props.tokenInRisk, props.tokenInRiskLoading),
        loading: props.payLoading,
        onAmount: props.onPayAmount,
        onIssue: props.onPayInputIssue,
        onAmountIntent: props.onAmountIntent,
        onToken: props.onSelectPayToken,
        onTokenIntent: props.onTokenSelectorIntent,
        onOpenRisk: props.onOpenRisk ? () => props.onOpenRisk?.('in') : undefined,
        onQuick: props.onQuickAmount,
      }}
      receive={{
        label: t('Receive'),
        name: 'swap-receive-amount',
        amount: props.exactOutput ? props.receiveAmount : limitSignificantFractionDigits(props.receiveAmount),
        token: toSwapTokenView(props.tokenOut),
        balance: formatBalance(props.receiveBalance),
        balanceAction: props.receiveBalanceAction,
        usdText: props.receiveAmount.trim() ? formatUsdAmount(valuation?.amountOutUsd) : undefined,
        priceImpactText: props.receiveAmount.trim() ? formatPriceImpactBps(priceImpactBps) : undefined,
        priceImpactLevel: getPriceImpactLevel(priceImpactBps),
        risk: toSwapRiskView(props.tokenOutRisk, props.tokenOutRiskLoading),
        loading: props.receiveLoading,
        readonly: props.receiveReadonly,
        onAmount: props.onReceiveAmount,
        onIssue: props.onReceiveInputIssue,
        onAmountIntent: props.onAmountIntent,
        onToken: props.onSelectReceiveToken,
        onTokenIntent: props.onTokenSelectorIntent,
        onOpenRisk: props.onOpenRisk ? () => props.onOpenRisk?.('out') : undefined,
      }}
      submitAction={<div className="swap-cta-stage">{submitAction}</div>}
      recipientField={props.recipientField}
      error={props.error}
      details={props.details}
      showDetails={props.showDetails}
      riskNotice={SwapActions
        ? <SwapActions valuation={valuation} />
        : undefined}
      onSwitchTokens={props.onSwitchTokens}
      onSettings={props.onSettings}
      onOpenHistory={props.onOpenHistory}
      onOpenChart={props.onOpenChart}
      onToggleRanking={props.onToggleRanking}
      rankingVisible={props.rankingVisible}
    />
  );
}
