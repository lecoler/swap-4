import { t } from '../../../../../../shared/i18n';
import type { SwapCtaModel } from '../../tx/swap-cta-model';
import { SwapActionButton } from './SwapActionButton';

export function SwapSeparatedActions(props: {
  model: Extract<SwapCtaModel, { layout: 'approval' }>;
  tokenSymbol: string;
  onResetApproval: () => void;
  onApprove: () => void;
}) {
  const { actions } = props.model;
  const reset = actions.resetApproval;
  const approval = actions.approval;
  const trade = actions.trade;

  const resetButton = reset.kind === 'hidden' ? undefined : (
    <SwapActionButton
      className="swap-approval-action"
      disabled={!['required', 'failed'].includes(reset.kind)}
      loading={reset.kind === 'checking' || reset.kind === 'submitting' || reset.kind === 'pending'}
      onClick={['required', 'failed'].includes(reset.kind) ? props.onResetApproval : undefined}
    >
      {reset.kind === 'checking' ? t('Checking approval')
        : reset.kind === 'notRequired' ? t('No reset needed')
          : reset.kind === 'submitting' ? t('Resetting approval')
            : reset.kind === 'pending' ? t('Waiting for reset confirmation')
              : reset.kind === 'failed' ? t('Retry approval reset')
                : t('Reset approval')}
    </SwapActionButton>
  );

  const approveEnabled = approval.kind === 'required' || approval.kind === 'failed';
  const approvalButton = (
    <SwapActionButton
      className="swap-approval-action"
      disabled={!approveEnabled}
      loading={approval.kind === 'checking' || approval.kind === 'submitting' || approval.kind === 'pending'}
      onClick={approveEnabled ? props.onApprove : undefined}
    >
      {approval.kind === 'checking' ? t('Checking approval')
        : approval.kind === 'blockedByReset' ? t('Reset approval first')
          : approval.kind === 'submitting' ? t('Approving')
            : approval.kind === 'pending' ? t('Approval submitted, waiting for confirmation')
              : approval.kind === 'failed' ? t('Retry approval {{symbol}}', { symbol: props.tokenSymbol })
                : approval.update
                  ? t('Update approval {{symbol}}', { symbol: props.tokenSymbol })
                  : t('Approve {{symbol}}', { symbol: props.tokenSymbol })}
    </SwapActionButton>
  );

  const tradeLoading = trade.kind === 'preparing' || trade.kind === 'submitting';
  const tradeLabel = trade.kind === 'blocked'
    ? t('Authorize before swapping')
    : trade.kind === 'preparing'
      ? t('Preparing trade')
      : trade.kind === 'submitting'
        ? t('Submitting swap')
        : trade.kind === 'failed'
          ? t('Transaction failed. Please retry.')
          : t('Authorize before swapping');
  const tradeButton = (
    <SwapActionButton
      warning={'warning' in props.model.baseAction ? props.model.baseAction.warning : false}
      disabled
      loading={tradeLoading}
    >
      {tradeLabel}
    </SwapActionButton>
  );

  if (!resetButton) {
    return (
      <div className="swap-separated-actions swap-separated-actions-inline">
        {approvalButton}
        {tradeButton}
      </div>
    );
  }

  return (
    <div className="swap-separated-actions">
      <div className="swap-approval-actions swap-approval-actions-paired">
        {resetButton}
        {approvalButton}
      </div>
      {tradeButton}
    </div>
  );
}
