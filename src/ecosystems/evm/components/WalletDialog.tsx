import { getWalletAsset } from '../assets/asset-manifest';
import { t } from '../../../shared/i18n';
import type { WalletId, WalletTarget } from '../domains/wallet/wallet-types';
import { WALLET_LAUNCH_GUIDANCE } from '../domains/wallet/wallet-launch';
import { BaseDialog } from './BaseDialog';

const SUPPORTED_WALLET_IDS: WalletId[] = ['metamask', 'tokenpocket', 'okx', 'binance', 'gate', 'injected'];

interface WalletDialogProps {
  open: boolean;
  wallets: WalletTarget[];
  onClose: () => void;
  onSelect: (wallet: WalletTarget) => void;
}

export function WalletDialog(props: WalletDialogProps) {
  const detectedById = new Map(props.wallets.map((wallet) => [wallet.id, wallet]));
  const options = SUPPORTED_WALLET_IDS.map((id) => {
    const wallet = detectedById.get(id);
    const asset = getWalletAsset(id);
    return {
      id,
      asset,
      detected: Boolean(wallet),
      wallet,
    };
  });

  return (
    <BaseDialog
      open={props.open}
      title={t('Connect Wallet')}
      closeLabel={t('Close')}
      panelClassName="wallet-dialog"
      onClose={props.onClose}
    >
      <div class="wallet-grid">
        {options.map((option) => {
          const wallet = option.wallet;
          const description = wallet
            ? wallet.mobileExchangeApp
              ? t('Exchange or mobile Web3 wallet')
              : t('Browser injected wallet')
            : t(WALLET_LAUNCH_GUIDANCE[option.id]);
          return (
            <button
              class={`wallet-card${option.detected ? '' : ' unavailable'}`}
              disabled={!wallet}
              key={option.id}
              type="button"
              onClick={() => {
                if (wallet) props.onSelect(wallet);
              }}
            >
              <img class="wallet-icon" src={option.asset.src} alt="" />
              <span class="wallet-copy">
                <span class="wallet-title-line">
                  <strong>{wallet?.label ?? option.asset.label}</strong>
                  <span class={`wallet-tag${option.detected ? '' : ' muted-tag'}`}>
                    {option.detected ? t('Connect') : t('Not detected')}
                  </span>
                </span>
                <span class="muted">{description}</span>
              </span>
            </button>
          );
        })}
      </div>
      <p class="dialog-note wallet-note">{t('Make sure you are using a trusted wallet environment.')}</p>
    </BaseDialog>
  );
}
