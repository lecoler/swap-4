import { getWalletAsset } from '../assets/asset-manifest';
import { t } from '../i18n';
import type { WalletTarget } from '../wallet/wallet-types';

interface WalletDialogProps {
  open: boolean;
  wallets: WalletTarget[];
  onClose: () => void;
  onSelect: (wallet: WalletTarget) => void;
}

export function WalletDialog(props: WalletDialogProps) {
  if (!props.open) return null;
  return (
    <div class="dialog-backdrop" role="dialog" aria-label={t('wallet.title')}>
      <div class="dialog wallet-dialog">
        <div class="dialog-header">
          <h2>{t('wallet.title')}</h2>
          <button class="icon-button" type="button" onClick={props.onClose} aria-label="关闭">
            x
          </button>
        </div>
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
      </div>
    </div>
  );
}
