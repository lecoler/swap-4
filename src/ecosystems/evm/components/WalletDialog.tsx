import { getWalletAsset } from '../assets/asset-manifest';
import { t } from '../../../shared/i18n';
import type { WalletId, WalletTarget } from '../domains/wallet/wallet-types';
import { WALLET_LAUNCH_GUIDANCE } from '../domains/wallet/wallet-launch';
import { WalletDialogView, type WalletOptionView } from '../../../shared/components/WalletDialogView';

const SUPPORTED_WALLET_IDS: WalletId[] = ['metamask', 'tokenpocket', 'okx', 'binance', 'gate', 'injected'];

interface WalletDialogProps {
  open: boolean;
  wallets: WalletTarget[];
  onClose: () => void;
  onReselectNetwork: () => void;
  onSelect: (wallet: WalletTarget) => void;
  connectingWalletId?: WalletId;
  error?: string;
}

export function WalletDialog(props: WalletDialogProps) {
  const detectedById = new Map(props.wallets.map((wallet) => [wallet.id, wallet]));
  const walletByOptionId = new Map<string, WalletTarget>();
  const options: WalletOptionView[] = SUPPORTED_WALLET_IDS.map((id) => {
    const wallet = detectedById.get(id);
    const asset = getWalletAsset(id);
    if (wallet) walletByOptionId.set(id, wallet);
    return {
      id,
      label: wallet?.label ?? asset.label,
      iconSrc: asset.src,
      detected: Boolean(wallet),
      description: wallet
        ? wallet.mobileExchangeApp
          ? t('Exchange or mobile Web3 wallet')
          : t('Browser injected wallet')
        : t(WALLET_LAUNCH_GUIDANCE[id]),
    };
  });

  return (
    <WalletDialogView
      open={props.open}
      title={t('Connect Wallet')}
      closeLabel={t('Close')}
      reselectNetworkLabel={t('Reselect network')}
      options={options}
      pendingOptionId={props.connectingWalletId}
      error={props.error}
      note={t('Make sure you are using a trusted wallet environment.')}
      onClose={props.onClose}
      onReselectNetwork={props.onReselectNetwork}
      onSelect={(option) => {
        const wallet = walletByOptionId.get(option.id);
        if (wallet) props.onSelect(wallet);
      }}
    />
  );
}
