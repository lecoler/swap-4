import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { Token } from '../../../domains/routefi/types';
import type { ValuationResult } from '../../../domains/market/usd-valuation';
import type { TokenRiskSummary } from '../../../domains/risk/token-risk';
import type { SwapStatus } from '../tx/swap-machine';
import { resolveSubmitState } from '../tx/submit-state';
import { t } from '../../../../../shared/i18n';
import { AmountBox } from '../../../components/AmountBox';
import { Button } from '../../../components/Button';
import { ErrorBanner } from '../../../components/ErrorBanner';
import { SettingsIcon } from '../../../components/SettingsIcon';
import { ChartIcon, HistoryIcon, RankingIcon } from '../../../components/SwapActionIcons';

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
  details?: ComponentChildren;
  showDetails?: boolean;
  submitText?: string;
  onOpenChart: () => void;
  onOpenHistory?: () => void;
  onToggleRanking?: () => void;
  rankingVisible?: boolean;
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
      connectWallet: t('Please connect wallet first'),
      routeSearching: t('Finding the best route'),
      quoteUnavailable: t('No quote'),
      launched: t('Launched'),
      tradingUnavailable: t('Trading unavailable'),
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
          <h1>{t('Swap tokens')}</h1>
        </div>
        <div class="panel-actions" aria-label={t('Trade tools')}>
          <button class="icon-button panel-action-button" type="button" aria-label={t('Open K-line chart')} onClick={props.onOpenChart}>
            <ChartIcon />
          </button>
          {props.onToggleRanking ? (
            <button
              class="icon-button panel-action-button"
              type="button"
              aria-label={props.rankingVisible ? t('Hide token rankings') : t('Show token rankings')}
              aria-pressed={props.rankingVisible}
              onClick={props.onToggleRanking}
            >
              <RankingIcon />
            </button>
          ) : null}
          <button class="icon-button panel-action-button" type="button" aria-label={t('History')} onClick={props.onOpenHistory}>
            <HistoryIcon />
          </button>
          <button class="icon-button panel-action-button" type="button" aria-label={t('Settings')} onClick={props.onSettings}>
            <SettingsIcon />
          </button>
        </div>
      </div>
      <AmountBox
        label={t('Pay')}
        name="swap-pay-amount"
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
        <button class="icon-button switch-button" type="button" aria-label={t('Switch tokens')} onClick={props.onSwitchTokens}>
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
        label={t('Receive')}
        name="swap-receive-amount"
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
    </section>
  );
}
