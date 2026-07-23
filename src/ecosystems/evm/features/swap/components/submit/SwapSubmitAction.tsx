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

export function SwapSubmitAction(props: { input: SwapActionInput; onSubmit: () => void }) {
  if (props.input.walletConnected === 0) {
    return <BlockedSwapButton label={t('Network mismatch')} warning={false} />;
  }
  const action = resolveSwapAction(props.input);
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
