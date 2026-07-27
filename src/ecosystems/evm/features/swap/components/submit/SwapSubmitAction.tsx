import { resolveSwapAction, type SwapActionInput } from '../../tx/swap-action-model';
import { BlockedSwapButton } from './SwapBlockedButtons';
import { ConnectWalletButton } from '../../../../../../shared/components/wallet/WalletActionButton';
import { t } from '../../../../../../shared/i18n';
import {
  ApproveButton,
  ConfirmSwapButton,
  PreparingSwapButton,
  SubmitIntentButton,
  TransactionLoadingButton,
} from './SwapTransactionButtons';
import { SwapSeparatedActions } from './SwapSeparatedActions';
import type { SwapApprovalPlan } from '../../../../domains/wallet/swap-approval-mode';
import type { SwapSubmitIntent } from '../../tx/swap-submit-attempt';

export function SwapSubmitAction(props: {
  input: SwapActionInput;
  onSubmit: () => void;
  separated?: {
    plan?: SwapApprovalPlan;
    allowanceReady: boolean;
    submitIntent?: SwapSubmitIntent;
    tokenSymbol: string;
    onResetApproval: () => void;
    onApprove: () => void;
    onSwap: () => void;
  };
}) {
  if (props.input.walletConnected === 0) {
    return <BlockedSwapButton label={t('Network mismatch')} warning={false} />;
  }
  const action = resolveSwapAction(props.input);
  const approvalIntentActive = props.separated?.submitIntent === 'resetApproval'
    || props.separated?.submitIntent === 'approve';
  const showSeparated = Boolean(
    props.separated?.allowanceReady
    && props.separated.plan?.status === 'action-required'
    && action.kind !== 'connectWallet'
    && action.kind !== 'blocked'
    && action.kind !== 'confirmSwap'
    && action.kind !== 'batchSubmitting'
    && action.kind !== 'swapSubmitting'
    && (action.kind !== 'preparing' || approvalIntentActive)
    && (action.kind !== 'failed' || approvalIntentActive),
  );
  if (props.separated && showSeparated) {
    return (
      <SwapSeparatedActions
        {...props.separated}
        baseAction={action}
        submitAttemptPhase={props.input.submitAttemptPhase}
      />
    );
  }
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
    case 'approve':
      return <ApproveButton label={action.label} onClick={props.onSubmit} />;
    case 'confirmSwap':
      return <ConfirmSwapButton label={action.label} warning={action.warning} onClick={props.onSubmit} />;
    default:
      return <TransactionLoadingButton label={action.label} />;
  }
}
