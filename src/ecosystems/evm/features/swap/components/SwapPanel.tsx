import type { ComponentChildren } from 'preact';
import type { Token } from '../../../domains/routefi/types';
import type { ValuationResult } from '../../../domains/market/usd-valuation';
import { RISK_INDICATOR_LABELS, type TokenRiskSummary } from '../../../domains/risk/token-risk-model';
import type { SwapStatus } from '../tx/swap-machine';
import { resolveSubmitState } from '../tx/submit-state';
import { t } from '../../../../../shared/i18n';
import { formatBalanceAmount, formatUsdAmount } from '../../../../../shared/format/number';
import { SwapPanelView } from '../../../../../shared/components/swap/SwapPanelView';
import type { SwapRiskView, SwapTokenView } from '../../../../../shared/components/swap/types';
import { formatPriceImpactBps, getPriceImpactLevel } from '../../../domains/market/price-impact';
import { TokenAvatar } from '../../../components/TokenAvatar';

interface SwapPanelProps {
  chainId: number;
  tokenIn?: Token;
  tokenOut?: Token;
  payAmount: string;
  receiveAmount: string;
  payBalance?: string;
  receiveBalance?: string;
  walletConnected?: boolean;
  payLoading?: boolean;
  receiveLoading?: boolean;
  receiveReadonly?: boolean;
  status: SwapStatus;
  error?: string;
  quoteBlockingMessage?: string;
  hasPendingQuoteEstimate?: boolean;
  balanceReady?: boolean;
  executableQuoteReady?: boolean;
  allowanceReady?: boolean;
  gasPriceReady?: boolean;
  capabilityReady?: boolean;
  valuation?: ValuationResult;
  tokenInRisk?: TokenRiskSummary;
  tokenOutRisk?: TokenRiskSummary;
  tokenInRiskLoading?: boolean;
  tokenOutRiskLoading?: boolean;
  details?: ComponentChildren;
  showDetails?: boolean;
  submitText?: string;
  submitWarning?: boolean;
  onOpenChart: () => void;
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
    label: t(RISK_INDICATOR_LABELS[severity]),
    loading,
  };
}

function formatBalance(balance: string | undefined): string {
  return balance === undefined ? '--' : (formatBalanceAmount(balance) ?? '--');
}

export function SwapPanel(props: SwapPanelProps) {
  const submitLoading =
    props.walletConnected !== false &&
    (
      props.status === 'finalLoading' ||
      props.status === 'batchSubmitting' ||
      props.status === 'approving' ||
      props.status === 'approvalPending' ||
      props.status === 'swapSubmitting'
    );
  const submitState = resolveSubmitState({
    status: props.status,
    tokenIn: props.tokenIn,
    tokenOut: props.tokenOut,
    payAmount: props.payAmount,
    payBalance: props.payBalance,
    walletConnected: props.walletConnected,
    quoteBlockingMessage: props.quoteBlockingMessage,
    hasPendingQuoteEstimate: props.hasPendingQuoteEstimate,
    balanceReady: props.balanceReady,
    executableQuoteReady: props.executableQuoteReady,
    allowanceReady: props.allowanceReady,
    gasPriceReady: props.gasPriceReady,
    capabilityReady: props.capabilityReady,
    text: {
      submit: props.submitText ?? t('Swap'),
      finalLoading: t('Preparing trade'),
      needApprove: t('Approve and Swap'),
      batchSubmitting: t('Submitting batch'),
      approve: t('Approve {{symbol}}', { symbol: props.tokenIn?.symbol ?? '' }),
      approving: t('Approving'),
      approvalPending: t('Approval submitted, waiting for confirmation'),
      ready: t('Confirm Swap'),
      swapSubmitting: t('Submitting swap'),
      selectToken: t('Select token'),
      inputAmount: t('Enter amount'),
      invalidAmount: t('Enter a valid amount'),
      insufficientBalance: t('Insufficient balance'),
      balanceLoading: t('Loading balance'),
      quoteRefreshing: t('Refreshing final quote'),
      allowanceLoading: t('Checking allowance'),
      gasPriceLoading: t('Preparing gas price'),
      capabilityLoading: t('Checking wallet capabilities'),
      connectWallet: t('Please connect wallet first'),
      routeSearching: t('Finding the best route'),
      quoteUnavailable: t('No quote'),
      launched: t('Launched'),
      tradingUnavailable: t('Trading unavailable'),
    },
  });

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
        onOpenRisk: () => props.onOpenRisk?.('in'),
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
        onOpenRisk: () => props.onOpenRisk?.('out'),
      }}
      submitText={submitState.text}
      submitDisabled={submitState.disabled}
      submitLoading={submitLoading}
      submitWarning={props.submitWarning}
      error={props.quoteBlockingMessage ? undefined : props.error}
      details={props.details}
      showDetails={props.showDetails}
      onSubmit={props.onSubmit}
      onSwitchTokens={props.onSwitchTokens}
      onSettings={props.onSettings}
      onOpenHistory={props.onOpenHistory}
      onOpenChart={props.onOpenChart}
      onToggleRanking={props.onToggleRanking}
      rankingVisible={props.rankingVisible}
    />
  );
}
