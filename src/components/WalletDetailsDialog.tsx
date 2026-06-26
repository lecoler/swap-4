import { getWalletAsset, getChainAsset } from '../assets/asset-manifest';
import { getChain } from '../config/chains';
import { t } from '../shared/i18n';
import { compactWalletAddress } from '../domains/tokens/address-format';
import type { WalletState } from '../domains/wallet/wallet-types';
import { BaseDialog } from './BaseDialog';
import { CopyIconButton } from './CopyIconButton';

interface WalletDetailsDialogProps {
  open: boolean;
  wallet?: WalletState;
  onClose: () => void;
  onDisconnect: () => void;
}

export function WalletDetailsDialog(props: WalletDetailsDialogProps) {
  if (!props.wallet) return null;

  const walletAsset = getWalletAsset(props.wallet.walletId);
  const chain = getChain(props.wallet.chainId);
  const chainAsset = getChainAsset(chain.id);

  return (
    <BaseDialog
      open={props.open}
      title={t('wallet.detailsTitle')}
      closeLabel={t('common.close')}
      panelClassName="wallet-details-dialog"
      onClose={props.onClose}
    >
      <div class="wallet-details-card">
        <img class="wallet-details-icon" src={walletAsset.src} alt="" />
        <div class="wallet-details-main">
          <span class="muted">{t('wallet.connectedWith')}</span>
          <strong>{walletAsset.label}</strong>
        </div>
      </div>
      <div class="wallet-detail-row">
        <span>{t('wallet.walletAddress')}</span>
        <strong class="detail-value">
          {compactWalletAddress(props.wallet.account)}
          <CopyIconButton value={props.wallet.account} ariaLabel={t('tokenSelector.copyAddress')} />
        </strong>
      </div>
      <div class="wallet-detail-row">
        <span>{t('wallet.connectedChain')}</span>
        <strong class="detail-value">
          <img class="asset-icon" src={chainAsset.src} alt="" />
          {chain.name}
        </strong>
      </div>
      <button class="button wallet-disconnect" type="button" onClick={props.onDisconnect}>
        {t('wallet.disconnect')}
      </button>
    </BaseDialog>
  );
}
