import { getWalletAsset, getChainAsset } from '../assets/asset-manifest';
import { getChain } from '../config/chains';
import { t } from '../../../shared/i18n';
import { compactWalletAddress } from '../domains/tokens/address-format';
import type { WalletState } from '../domains/wallet/wallet-types';
import { WalletDetailsDialogView } from '../../../shared/components/WalletDetailsDialogView';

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
    <WalletDetailsDialogView
      open={props.open}
      title={t('Wallet Details')}
      closeLabel={t('Close')}
      wallet={{
        walletLabel: walletAsset.label,
        walletIconSrc: walletAsset.src,
        address: props.wallet.account,
        compactAddress: compactWalletAddress(props.wallet.account),
        networkLabel: chain.name,
        networkIconSrc: chainAsset.src,
      }}
      copyAddressLabel={t('Copy contract address')}
      onClose={props.onClose}
      onDisconnect={props.onDisconnect}
    />
  );
}
