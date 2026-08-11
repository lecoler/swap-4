import { t } from '../i18n';
import { BaseDialog } from './BaseDialog';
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
  onReselectNetwork?: () => void;
  onClose: () => void;
  onSelect: (option: WalletOptionView) => void;
}

export function WalletDialogView(props: WalletDialogViewProps) {
  return (
    <BaseDialog
      open={props.open}
      title={props.title ?? t('Connect Wallet')}
      closeLabel={props.closeLabel ?? t('Close')}
      panelClassName="wallet-dialog"
      mobileHeight="compact"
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
            disabled={!option.detected}
            key={option.id}
            type="button"
            onClick={() => props.onSelect(option)}
          >
            <img class="wallet-icon" src={option.iconSrc} alt="" />
            <span class="wallet-copy">
              <span class="wallet-title-line">
                <strong>{option.label}</strong>
                <span class={`wallet-tag${option.detected ? '' : ' muted-tag'}`}>
                  {option.detected ? t('Connect') : t('Not detected')}
                </span>
              </span>
              <span class="muted">{option.description}</span>
            </span>
          </button>
        ))}
      </div>
      {props.note ? <p class="dialog-note wallet-note">{props.note}</p> : null}
    </BaseDialog>
  );
}
