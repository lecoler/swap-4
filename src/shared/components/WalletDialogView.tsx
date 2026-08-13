import { t } from '../i18n';
import { BaseDialog } from './BaseDialog';
import { useState } from 'preact/hooks';
import '../../styles/dialog-extras.css';

export interface WalletOptionView {
  id: string;
  label: string;
  iconSrc: string;
  detected: boolean;
  description: string;
}

export interface WalletDialogViewProps {
  open: boolean;
  options: WalletOptionView[];
  title?: string;
  closeLabel?: string;
  note?: string;
  reselectNetworkLabel?: string;
  pendingOptionId?: string;
  error?: string;
  onReselectNetwork?: () => void;
  onClose: () => void;
  onSelect: (option: WalletOptionView) => void | Promise<void>;
}

const WALLET_DIALOG_FIRST_OPTION_HEIGHT = 206;
const WALLET_DIALOG_ADDITIONAL_OPTION_HEIGHT = 94;
const WALLET_DIALOG_NOTE_HEIGHT = 31;
const WALLET_DIALOG_MAX_MOBILE_HEIGHT = 560;

export function WalletDialogView(props: WalletDialogViewProps) {
  const [localPendingOptionId, setLocalPendingOptionId] = useState<string>();
  const [localError, setLocalError] = useState('');
  const pendingOptionId = props.pendingOptionId ?? localPendingOptionId;
  const error = props.error ?? localError;
  const walletDialogMobileHeight = Math.min(
    WALLET_DIALOG_MAX_MOBILE_HEIGHT,
    WALLET_DIALOG_FIRST_OPTION_HEIGHT
      + Math.max(0, props.options.length - 1) * WALLET_DIALOG_ADDITIONAL_OPTION_HEIGHT
      + (props.note ? WALLET_DIALOG_NOTE_HEIGHT : 0),
  );
  const selectWallet = async (option: WalletOptionView) => {
    if (pendingOptionId) return;
    setLocalPendingOptionId(option.id);
    setLocalError('');
    try {
      await props.onSelect(option);
    } catch {
      setLocalError(t('Wallet connection failed. Try again.'));
    } finally {
      setLocalPendingOptionId(undefined);
    }
  };

  return (
    <BaseDialog
      open={props.open}
      title={props.title ?? t('Connect Wallet')}
      closeLabel={props.closeLabel ?? t('Close')}
      panelClassName="wallet-dialog"
      mobileHeight={walletDialogMobileHeight}
      headerActions={props.onReselectNetwork ? (
        <button
          class="button secondary dialog-title-action network-reselect-action"
          type="button"
          onClick={props.onReselectNetwork}
        >
          {props.reselectNetworkLabel ?? t('Reselect network')}
        </button>
      ) : null}
      onClose={props.onClose}
    >
      <div class="wallet-grid">
        {props.options.map((option) => (
          <button
            class={`wallet-card${option.detected ? '' : ' unavailable'}`}
            disabled={!option.detected || Boolean(pendingOptionId)}
            key={option.id}
            type="button"
            onClick={() => void selectWallet(option)}
          >
            <img class="wallet-icon" src={option.iconSrc} alt="" />
            <span class="wallet-copy">
              <span class="wallet-title-line">
                <strong>{option.label}</strong>
                <span class={`wallet-tag${option.detected ? '' : ' muted-tag'}`}>
                  {pendingOptionId === option.id
                    ? t('Connecting...')
                    : option.detected ? t('Connect') : t('Not detected')}
                </span>
              </span>
              <span class="muted">{option.description}</span>
            </span>
          </button>
        ))}
      </div>
      {error ? <p class="dialog-note wallet-error" role="alert">{error}</p> : null}
      {props.note ? <p class="dialog-note wallet-note">{props.note}</p> : null}
    </BaseDialog>
  );
}
