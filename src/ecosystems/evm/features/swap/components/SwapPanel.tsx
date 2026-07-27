import type { ComponentChildren } from 'preact';
import type { Token } from '../../../domains/routefi/types';
import type { ValuationResult } from '../../../domains/market/usd-valuation';
import type { TokenRiskSummary } from '../../../domains/risk/token-risk-model';
import type { QuoteActionSnapshot } from '../tx/swap-action-model';
import type { SubmitAttemptPhase } from '../tx/swap-submit-attempt';
import { t } from '../../../../../shared/i18n';
import { formatBalanceAmount, formatUsdAmount } from '../../../../../shared/format/number';
import { SwapPanelView } from '../../../../../shared/components/swap/SwapPanelView';
import type { SwapRiskView, SwapTokenView } from '../../../../../shared/components/swap/types';
import { formatPriceImpactBps, getPriceImpactLevel } from '../../../domains/market/price-impact';
import { TokenAvatar } from '../../../components/TokenAvatar';
import { useLazyComponent } from '../../../../../shared/hooks/useLazyComponent';
import { ConnectWalletButton } from '../../../../../shared/components/wallet/WalletActionButton';
import { Button } from '../../../../../shared/components/Button';
import { ZERO_ADDRESS } from '../../../config/chains';
import { getErc20ApprovalStrategy } from '../../../domains/wallet/approval-policy';
import type { SwapApprovalPlan } from '../../../domains/wallet/swap-approval-mode';
import type { SwapSubmitIntent } from '../tx/swap-submit-attempt';

let swapSubmitActionPromise: Promise<typeof import('./submit/SwapSubmitAction')> | undefined;
const loadSwapSubmitAction = () => {
  swapSubmitActionPromise ??= import('./submit/SwapSubmitAction').catch((error) => {
    swapSubmitActionPromise = undefined;
    throw error;
  });
  return swapSubmitActionPromise.then((module) => module.SwapSubmitAction);
};

interface SwapPanelProps {
  chainId: number;
  tokenIn?: Token;
  tokenOut?: Token;
  payAmount: string;
  receiveAmount: string;
  payBalance?: string;
  receiveBalance?: string;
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
  approvalPlan?: SwapApprovalPlan;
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
  showDetails?: boolean;
  submitText?: string;
  submitWarning?: boolean;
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
  onSwap?: () => void;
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
  const submitInput = {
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
    text: {
      submit: props.submitText ?? t('Swap'),
      preparing: t('Preparing trade'),
      batchSubmitting: t('Submitting batch'),
      approve: t('Approve {{symbol}}', { symbol: props.tokenIn?.symbol ?? '' }),
      approving: t('Approving'),
      approvalPending: t('Approval submitted, waiting for confirmation'),
      ready: props.gasSavingEnabled ? (props.submitText ?? t('Swap')) : t('Confirm Swap'),
      swapSubmitting: t('Submitting swap'),
      selectToken: t('Select token'),
      inputAmount: t('Enter amount'),
      invalidAmount: t('Enter a valid amount'),
      invalidRecipient: t('Enter a valid recipient address'),
      insufficientBalance: t('Insufficient balance'),
      connectWallet: t('Please connect wallet first'),
      routeSearching: t('Finding the best route'),
      quoteUnavailable: t('No quote'),
      launched: t('Launched'),
      tradingUnavailable: t('Trading unavailable'),
      rateLimited: t('Too many requests. Try again later.'),
      error: t('Transaction failed. Please retry.'),
    },
  };
  const submitAttemptPhase = props.submitAttemptPhase ?? 'idle';
  const presentedSubmitAttemptPhase = props.gasSavingEnabled && submitAttemptPhase === 'approveReady'
    ? 'swapReady'
    : submitAttemptPhase;
  const separated = props.tokenIn
    && props.tokenIn.address.toLowerCase() !== ZERO_ADDRESS
    && props.allowanceFlowEnabled !== false
    && !props.gasSavingEnabled
    ? {
        strategy: getErc20ApprovalStrategy(props.chainId, props.tokenIn.address),
        plan: props.approvalPlan,
        allowanceReady: props.allowanceReady !== false && Boolean(props.approvalPlan),
        submitIntent: props.submitIntent,
        tokenSymbol: props.tokenIn.symbol,
        onResetApproval: props.onResetApproval ?? props.onSubmit,
        onApprove: props.onApprove ?? props.onSubmit,
        onSwap: props.onSwap ?? props.onSubmit,
      }
    : undefined;
  const submitAction = props.walletConnected === false ? (
    <ConnectWalletButton
      presentation="swap"
      label={submitInput.text.connectWallet}
      warning={props.submitWarning}
      onClick={props.onSubmit}
    />
  ) : SwapSubmitAction ? (
    <SwapSubmitAction
      input={{
        ...submitInput,
        submitAttemptPhase: presentedSubmitAttemptPhase,
        warning: props.submitWarning,
      }}
      onSubmit={props.onSubmit}
      separated={separated}
    />
  ) : (
    <Button
      className="swap-cta"
      variant="primary"
      size="lg"
      block
      ariaLabel={submitInput.text.preparing}
      disabled
      loading
    >
      {submitInput.text.preparing}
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
