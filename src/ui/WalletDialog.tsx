import { getWalletAsset } from '../assets/asset-manifest';
import { t } from '../i18n';
import type { WalletTarget } from '../wallet/wallet-types';
import { BaseDialog } from './BaseDialog';

interface WalletDialogProps {
  open: boolean;
  wallets: WalletTarget[];
  onClose: () => void;
  onSelect: (wallet: WalletTarget) => void;
}

export function WalletDialog(props: WalletDialogProps) {
  return (
    <BaseDialog open={props.open} title={t('wallet.title')} panelClassName="wallet-dialog" onClose={props.onClose}>
      {props.wallets.length ? (
        <div class="wallet-grid">
          {props.wallets.map((wallet) => (
            <button class="wallet-card" key={wallet.id} type="button" onClick={() => props.onSelect(wallet)}>
              <img class="wallet-icon" src={getWalletAsset(wallet.id).src} alt="" />
              <span>
                <strong>{wallet.label}</strong>
                <div class="muted">
                  {wallet.mobileExchangeApp ? t('wallet.exchangeWallet') : t('wallet.injectedWallet')}
                </div>
              </span>
            </button>
          ))}
        </div>
      ) : (
        <div class="empty-state">{t('wallet.noWallet')}</div>
      )}
      <p class="dialog-note">{t('wallet.safety')}</p>
    </BaseDialog>
  );
}
