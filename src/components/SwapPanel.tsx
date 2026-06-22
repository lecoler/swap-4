import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { Token } from '../routefi/types';
import type { ValuationResult } from '../market/usd-valuation';
import type { TokenRiskSummary } from '../risk/token-risk';
import type { SwapStatus } from '../swap/swap-machine';
import { resolveSubmitState } from '../swap/submit-state';
import { t } from '../i18n';
import { AmountBox } from './AmountBox';
import { Button } from './Button';
import { ErrorBanner } from './ErrorBanner';
import { TxProgress } from './TxProgress';
import { SettingsIcon } from './SettingsIcon';
import { ChartIcon, HistoryIcon } from './SwapActionIcons';

const DETAILS_ANIMATION_MS = 220;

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
  valuation?: ValuationResult;
  tokenInRisk?: TokenRiskSummary;
  tokenOutRisk?: TokenRiskSummary;
  tokenInRiskLoading?: boolean;
  tokenOutRiskLoading?: boolean;
  txStatus?: string;
  txHash?: string;
  details?: ComponentChildren;
  showDetails?: boolean;
  submitText?: string;
  onOpenChart: () => void;
  onOpenHistory?: () => void;
  onOpenRisk?: (side: 'in' | 'out') => void;
  onPayAmount: (value: string) => void;
  onReceiveAmount: (value: string) => void;
  onSelectPayToken: () => void;
  onSelectReceiveToken: () => void;
  onSwitchTokens: () => void;
  onSettings: () => void;
  onQuickAmount: (percent: number) => void;
  onSubmit: () => void;
}

export function SwapPanel(props: SwapPanelProps) {
  const [detailsMounted, setDetailsMounted] = useState(Boolean(props.showDetails));
  const submitLoading =
    props.status === 'finalLoading' ||
    props.status === 'batchSubmitting' ||
    props.status === 'approving' ||
    props.status === 'swapSubmitting';
  const submitState = resolveSubmitState({
    status: props.status,
    tokenIn: props.tokenIn,
    tokenOut: props.tokenOut,
    payAmount: props.payAmount,
    payBalance: props.payBalance,
    walletConnected: props.walletConnected,
    quoteBlockingMessage: props.quoteBlockingMessage,
    hasPendingQuoteEstimate: props.hasPendingQuoteEstimate,
    text: {
      submit: props.submitText ?? t('swap.submit'),
      finalLoading: t('swap.submitFinalLoading'),
      needApprove: t('swap.submitNeedApprove'),
      batchSubmitting: t('swap.submitBatchLoading'),
      approve: t('swap.submitApprove', { symbol: props.tokenIn?.symbol ?? '' }),
      approving: t('swap.submitApproveLoading'),
      ready: t('swap.submitReady'),
      swapSubmitting: t('swap.submitSwapLoading'),
      selectToken: t('swap.submitSelectToken'),
      inputAmount: t('swap.submitInputAmount'),
      invalidAmount: t('swap.submitInvalidAmount'),
      insufficientBalance: t('swap.submitInsufficientBalance'),
      connectWallet: t('swap.submitConnectWallet'),
      routeSearching: t('swap.submitRouteSearching'),
      quoteUnavailable: t('swap.submitQuoteUnavailable'),
      launched: t('swap.submitLaunched'),
      tradingUnavailable: t('swap.submitTradingUnavailable'),
    },
  });

  useEffect(() => {
    if (props.showDetails) {
      setDetailsMounted(true);
      return;
    }
    const timer = window.setTimeout(() => setDetailsMounted(false), DETAILS_ANIMATION_MS);
    return () => window.clearTimeout(timer);
  }, [props.showDetails]);

  return (
    <section class="swap-panel">
      <div class="panel-header">
        <div class="panel-title-block">
          <h1>{t('swap.exchangeTitle')}</h1>
        </div>
        <div class="panel-actions" aria-label={t('swap.actions')}>
          <button class="icon-button panel-action-button" type="button" aria-label={t('chart.open')} onClick={props.onOpenChart}>
            <ChartIcon />
          </button>
          <button class="icon-button panel-action-button" type="button" aria-label={t('history.title')} onClick={props.onOpenHistory}>
            <HistoryIcon />
          </button>
          <button class="icon-button panel-action-button" type="button" aria-label={t('swap.settings')} onClick={props.onSettings}>
            <SettingsIcon />
          </button>
        </div>
      </div>
      <AmountBox
        label={t('swap.pay')}
        amount={props.payAmount}
        token={props.tokenIn}
        balance={props.payBalance}
        usd={props.valuation?.amountInUsd}
        risk={props.tokenInRisk}
        riskLoading={props.tokenInRiskLoading}
        loading={props.payLoading}
        onAmount={props.onPayAmount}
        onToken={props.onSelectPayToken}
        onOpenRisk={() => props.onOpenRisk?.('in')}
        onQuick={props.onQuickAmount}
      />
      <div class="switch-row">
        <button class="icon-button switch-button" type="button" aria-label={t('swap.switchTokens')} onClick={props.onSwitchTokens}>
          <svg class="switch-icon switch-icon-down" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 4v14" />
            <path d="M7 13l5 5 5-5" />
          </svg>
          <svg class="switch-icon switch-icon-swap" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M8 4v14" />
            <path d="M4 14l4 4 4-4" />
            <path d="M16 20V6" />
            <path d="M12 10l4-4 4 4" />
          </svg>
        </button>
      </div>
      <AmountBox
        label={t('swap.receive')}
        amount={props.receiveAmount}
        token={props.tokenOut}
        balance={props.receiveBalance}
        usd={props.valuation?.amountOutUsd}
        priceImpactBps={props.valuation?.estimatedImpactBps}
        risk={props.tokenOutRisk}
        riskLoading={props.tokenOutRiskLoading}
        loading={props.receiveLoading}
        readonly={props.receiveReadonly}
        onAmount={props.onReceiveAmount}
        onToken={props.onSelectReceiveToken}
        onOpenRisk={() => props.onOpenRisk?.('out')}
      />
      <div class={`swap-details-shell${props.showDetails ? ' expanded' : ''}`} aria-hidden={!props.showDetails}>
        <div class="swap-details-shell-inner">{detailsMounted ? props.details : null}</div>
      </div>
      <Button
        className="swap-cta"
        variant="primary"
        size="lg"
        block
        ariaLabel={submitState.text}
        disabled={submitState.disabled}
        loading={submitLoading}
        onClick={props.onSubmit}
      >
        {submitState.text}
      </Button>
      {/* 询价阻断错误已经放到主按钮上，避免按钮下方重复展示同一条错误。 */}
      <ErrorBanner message={props.quoteBlockingMessage ? undefined : props.error} />
      <TxProgress status={props.txStatus} hash={props.txHash} chainId={props.chainId} />
    </section>
  );
}
