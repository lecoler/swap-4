import type {
  SwapActionInput,
  SwapCtaWarningReason,
} from '../../tx/swap-action-model';
import { BlockedSwapButton } from './SwapBlockedButtons';
import { ConnectWalletButton } from '../../../../../../shared/components/wallet/WalletActionButton';
import { t } from '../../../../../../shared/i18n';
import {
  PreparingSwapButton,
  SubmitIntentButton,
  TransactionLoadingButton,
} from './SwapTransactionButtons';
import { SwapSeparatedActions } from './SwapSeparatedActions';
import {
  resolveSwapCtaModel,
  type SwapApprovalUiState,
} from '../../tx/swap-cta-model';
import type { SwapSubmitIntent } from '../../tx/swap-submit-attempt';

function warningSubmitLabel(
  reason: SwapCtaWarningReason | undefined,
  fallback: string,
): string {
  switch (reason) {
    case 1:
      return t('High slippage, continue');
    case 2:
      return t('High price impact, continue');
    case 3:
      return t('High trade risk, continue');
    default:
      return fallback;
  }
}

export function SwapSubmitAction(props: {
  input: Omit<SwapActionInput, 'text'> & { submitText?: string };
  preserveSubmitTextOnWarning?: boolean;
  onSubmit: () => void;
  approval: SwapApprovalUiState;
  allowanceFlowEnabled: boolean;
  gasSavingEnabled: boolean;
  submitIntent?: SwapSubmitIntent;
  tokenSymbol: string;
  onResetApproval: () => void;
  onApprove: () => void;
}) {
  if (props.input.walletConnected === 0) {
    return <BlockedSwapButton label={t('Network mismatch')} warning={false} />;
  }
  const input: SwapActionInput = {
    ...props.input,
    text: {
      submit: props.input.submitText ?? t('Swap'),
      preparing: t('Preparing trade'),
      batchSubmitting: t('Submitting batch'),
      approving: t('Approving'),
      approvalPending: t('Approval submitted, waiting for confirmation'),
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
  const model = resolveSwapCtaModel({
    action: input,
    approval: props.approval,
    allowanceFlowEnabled: props.allowanceFlowEnabled,
    gasSavingEnabled: props.gasSavingEnabled,
    submitIntent: props.submitIntent,
  });
  if (model.layout === 'approval') {
    return (
      <SwapSeparatedActions
        model={model}
        tokenSymbol={props.tokenSymbol}
        onResetApproval={props.onResetApproval}
        onApprove={props.onApprove}
      />
    );
  }
  const { action } = model;
  switch (action.kind) {
    case 'connectWallet':
      return <ConnectWalletButton presentation="swap" label={t('Please connect wallet first')} warning={action.warning} onClick={props.onSubmit} />;
    case 'blocked':
      return <BlockedSwapButton label={action.label} warning={action.warning} />;
    case 'submitIntent':
      return (
        <SubmitIntentButton
          label={props.preserveSubmitTextOnWarning
            ? action.label
            : warningSubmitLabel(input.warning, action.label)}
          warning={action.warning}
          onClick={props.onSubmit}
        />
      );
    case 'failed':
      return <SubmitIntentButton label={action.label} onClick={props.onSubmit} />;
    case 'preparing':
      return <PreparingSwapButton label={action.label} />;
    default:
      return <TransactionLoadingButton label={action.label} />;
  }
}
