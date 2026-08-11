import { t } from '../i18n';
import { BaseDialog } from './BaseDialog';
import { CopyIconButton } from './CopyIconButton';
import '../../styles/dialog-extras.css';

export interface WalletDetailsViewModel {
  walletLabel: string;
  walletIconSrc?: string;
  address: string;
  compactAddress: string;
  networkLabel: string;
  networkIconSrc?: string;
}

export interface WalletDetailsDialogViewProps {
  open: boolean;
  wallet: WalletDetailsViewModel;
  title?: string;
  closeLabel?: string;
  copyAddressLabel?: string;
  onClose: () => void;
  onDisconnect: () => void;
}

const WALLET_DETAILS_MOBILE_HEIGHT = 340;

export function WalletDetailsDialogView(props: WalletDetailsDialogViewProps) {
  return (
    <BaseDialog
      open={props.open}
      title={props.title ?? t('Wallet Details')}
      closeLabel={props.closeLabel ?? t('Close')}
      panelClassName="wallet-details-dialog"
      mobileHeight={WALLET_DETAILS_MOBILE_HEIGHT}
      onClose={props.onClose}
    >
      <div class="wallet-details-card">
        {props.wallet.walletIconSrc ? <img class="wallet-details-icon" src={props.wallet.walletIconSrc} alt="" /> : null}
        <div class="wallet-details-main">
          <span class="muted">{t('Connected wallet')}</span>
          <strong>{props.wallet.walletLabel}</strong>
        </div>
      </div>
      <div class="wallet-detail-row">
        <span>{t('Wallet address')}</span>
        <strong class="detail-value">
          {props.wallet.compactAddress}
          <CopyIconButton value={props.wallet.address} ariaLabel={props.copyAddressLabel ?? t('Copy contract address')} />
        </strong>
      </div>
      <div class="wallet-detail-row">
        <span>{t('Current network')}</span>
        <strong class="detail-value">
          {props.wallet.networkIconSrc ? <img class="asset-icon" src={props.wallet.networkIconSrc} alt="" /> : null}
          {props.wallet.networkLabel}
        </strong>
      </div>
      <button class="button wallet-disconnect" type="button" onClick={props.onDisconnect}>
        {t('Disconnect wallet')}
      </button>
    </BaseDialog>
  );
}
