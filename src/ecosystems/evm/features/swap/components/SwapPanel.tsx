import type { ComponentChildren } from 'preact';
import type { Token } from '../../../domains/routefi/types';
import type { ValuationResult } from '../../../domains/market/usd-valuation';
import type { TokenRiskSummary } from '../../../domains/risk/token-risk-model';
import type {
  QuoteActionSnapshot,
  SwapActionInput,
  SwapCtaWarningReason,
} from '../tx/swap-action-model';
import type { SubmitAttemptPhase } from '../tx/swap-submit-attempt';
import { t } from '../../../../../shared/i18n';
import { formatBalanceAmount, formatUsdAmount } from '../../../../../shared/format/number';
import { SwapPanelView } from '../../../../../shared/components/swap/SwapPanelView';
import type {
  SwapRiskView,
  SwapTokenView,
  TokenBalanceActionView,
} from '../../../../../shared/components/swap/types';
import { formatPriceImpactBps, getPriceImpactLevel } from '../../../domains/market/price-impact';
import { TokenAvatar } from '../../../components/TokenAvatar';
import { useLazyComponent } from '../../../../../shared/hooks/useLazyComponent';
import { ConnectWalletButton } from '../../../../../shared/components/wallet/WalletActionButton';
import { Button } from '../../../../../shared/components/Button';
import type { SwapSubmitIntent } from '../tx/swap-submit-attempt';
import type { SwapApprovalUiState } from '../tx/swap-cta-model';

let swapSubmitActionPromise: Promise<
  (typeof import('./submit/SwapSubmitAction'))['SwapSubmitAction']
> | undefined;
const loadSwapSubmitAction = () => swapSubmitActionPromise ??= import('./submit/SwapSubmitAction').then(
  (module) => module.SwapSubmitAction,
  (error) => {
    swapSubmitActionPromise = undefined;
    throw error;
  },
);

interface SwapPanelProps {
  chainId: number;
  tokenIn?: Token;
  tokenOut?: Token;
  payAmount: string;
  receiveAmount: string;
  payBalance?: string;
  receiveBalance?: string;
  payBalanceAction?: TokenBalanceActionView;
  receiveBalanceAction?: TokenBalanceActionView;
  /** `0` means the wallet is connected on another network. */
  walletConnected?: boolean | 0;
  payLoading?: boolean;
  receiveLoading?: boolean;
  receiveReadonly?: boolean;
  quoteAction: QuoteActionSnapshot;
  error?: string;
  quoteBlockingMessage?: string;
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
  protectionBlockedMessage?: string;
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

function toSwapTokenView(token: Token | undefined): SwapTokenView | undefined {
  if (!token) return undefined;
  return {
    id: `${token.chainId}:${token.address.toLowerCase()}`,
    symbol: token.symbol,
    name: token.name,
    logoUrl: token.logoUrl,
    imported: token.imported,
    avatar: <TokenAvatar token={token} size="sm" />,
  };
}

function toSwapRiskView(risk: TokenRiskSummary | undefined, loading?: boolean): SwapRiskView | undefined {
  if (!risk && !loading) return undefined;
  const severity = loading ? 'loading' : (risk?.severity ?? 'unknown');
  return {
    level: severity === 'critical' ? 'high' : severity,
    label: t('Risk Check'),
    loading,
  };
}

function formatBalance(balance: string | undefined): string {
  return balance === undefined ? '--' : (formatBalanceAmount(balance) ?? '--');
}

export function SwapPanel(props: SwapPanelProps) {
  const SwapSubmitAction = useLazyComponent(props.walletConnected !== false, loadSwapSubmitAction);
  const submitAttemptPhase = props.submitAttemptPhase ?? 'idle';
  const submitInput: Omit<SwapActionInput, 'text'> & { submitText?: string } = {
    quote: props.quoteAction,
    tokenIn: props.tokenIn,
    tokenOut: props.tokenOut,
    payAmount: props.payAmount,
    payBalance: props.payBalance,
    walletConnected: props.walletConnected,
    balanceReady: props.balanceReady,
    allowanceReady: props.allowanceReady,
    gasPriceReady: props.gasPriceReady,
    capabilityReady: props.capabilityReady,
    recipientReady: props.recipientReady,
    protectionBlockedMessage: props.protectionBlockedMessage,
    submitAttemptPhase,
    submitText: props.submitText,
    warning: props.submitWarning,
  };
  const submitAction = props.walletConnected === false ? (
    <ConnectWalletButton
      presentation="swap"
      label={t('Please connect wallet first')}
      warning={submitInput.warning as boolean | undefined}
      onClick={props.onSubmit}
    />
  ) : SwapSubmitAction ? (
    <SwapSubmitAction
      input={submitInput}
      priceImpactBps={props.valuation?.estimatedImpactBps}
      preserveSubmitTextOnWarning={props.preserveSubmitTextOnWarning}
      onSubmit={props.onSubmit}
      approval={props.approvalState ?? { kind: 'not-applicable' }}
      allowanceFlowEnabled={props.allowanceFlowEnabled !== false}
      gasSavingEnabled={Boolean(props.gasSavingEnabled)}
      submitIntent={props.submitIntent}
      tokenSymbol={props.tokenIn?.symbol ?? ''}
      onResetApproval={props.onResetApproval ?? props.onSubmit}
      onApprove={props.onApprove ?? props.onSubmit}
    />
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
  );

  return (
    <SwapPanelView
      title={t('Swap tokens')}
      pay={{
        label: t('Pay'),
        name: 'swap-pay-amount',
        amount: props.payAmount,
        token: toSwapTokenView(props.tokenIn),
        balance: formatBalance(props.payBalance),
        balanceAction: props.payBalanceAction,
        usdText: props.payAmount.trim() ? formatUsdAmount(props.valuation?.amountInUsd) : undefined,
        risk: toSwapRiskView(props.tokenInRisk, props.tokenInRiskLoading),
        loading: props.payLoading,
        onAmount: props.onPayAmount,
        onAmountIntent: props.onAmountIntent,
        onToken: props.onSelectPayToken,
        onTokenIntent: props.onTokenSelectorIntent,
        onOpenRisk: props.onOpenRisk ? () => props.onOpenRisk?.('in') : undefined,
        onQuick: props.onQuickAmount,
      }}
      receive={{
        label: t('Receive'),
        name: 'swap-receive-amount',
        amount: props.receiveAmount,
        token: toSwapTokenView(props.tokenOut),
        balance: formatBalance(props.receiveBalance),
        balanceAction: props.receiveBalanceAction,
        usdText: props.receiveAmount.trim() ? formatUsdAmount(props.valuation?.amountOutUsd) : undefined,
        priceImpactText: props.receiveAmount.trim() ? formatPriceImpactBps(props.valuation?.estimatedImpactBps) : undefined,
        priceImpactLevel: getPriceImpactLevel(props.valuation?.estimatedImpactBps),
        risk: toSwapRiskView(props.tokenOutRisk, props.tokenOutRiskLoading),
        loading: props.receiveLoading,
        readonly: props.receiveReadonly,
        onAmount: props.onReceiveAmount,
        onAmountIntent: props.onAmountIntent,
        onToken: props.onSelectReceiveToken,
        onTokenIntent: props.onTokenSelectorIntent,
        onOpenRisk: props.onOpenRisk ? () => props.onOpenRisk?.('out') : undefined,
      }}
      submitAction={submitAction}
      recipientField={props.recipientField}
      error={props.quoteBlockingMessage ? undefined : props.error}
      details={props.details}
      showDetails={props.showDetails}
      onSwitchTokens={props.onSwitchTokens}
      onSettings={props.onSettings}
      onOpenHistory={props.onOpenHistory}
      onOpenChart={props.onOpenChart}
      onToggleRanking={props.onToggleRanking}
      rankingVisible={props.rankingVisible}
    />
  );
}
