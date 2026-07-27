import type { SwapActionInput } from '../../tx/swap-action-model';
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

export function SwapSubmitAction(props: {
  input: SwapActionInput;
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
  const model = resolveSwapCtaModel({
    action: props.input,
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
    case 'failed':
      return <SubmitIntentButton label={action.label} warning={'warning' in action && action.warning} onClick={props.onSubmit} />;
    case 'preparing':
      return <PreparingSwapButton label={action.label} />;
    default:
      return <TransactionLoadingButton label={action.label} />;
  }
}
