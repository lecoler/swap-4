import type { AppChain } from '../config/chains';
import { getSelectableNetworks, type SelectableNetwork } from '../../../config/networks';
import { NetworkSelectionDialog } from '../../../shared/components/NetworkSelectionDialog';
import { t } from '../../../shared/i18n';
import type { WalletState } from '../domains/wallet/wallet-types';
import { readWalletNetworkName } from '../domains/wallet/wallet-network';

interface NetworkDialogProps {
  open: boolean;
  chains: AppChain[];
  chainId: number;
  walletNetwork?: Pick<WalletState, 'chainId' | 'provider'>;
  onPreload?: (network: SelectableNetwork) => void;
  onClose: () => void;
  onSelect: (network: SelectableNetwork) => void;
}

export function NetworkDialog(props: NetworkDialogProps) {
  const chainsById = new Map(props.chains.map((chain) => [chain.id, chain]));
  const visibleNetworks = getSelectableNetworks().filter(
    (network) => network.networkKind === 'solana' || chainsById.has(network.chainId),
  );
  const supportedWalletNetwork = props.walletNetwork
    ? visibleNetworks.find(
        (network) => network.networkKind === 'evm' && network.chainId === props.walletNetwork?.chainId,
      )
    : undefined;
  const appNetwork = visibleNetworks.find(
    (network) => network.networkKind === 'evm' && network.chainId === props.chainId,
  );
  const selected = props.walletNetwork ? supportedWalletNetwork : appNetwork;
  const orderedNetworks = supportedWalletNetwork
    ? [supportedWalletNetwork, ...visibleNetworks.filter((network) => network.key !== supportedWalletNetwork.key)]
    : visibleNetworks;
  const unsupportedCurrentNetwork = props.walletNetwork && !supportedWalletNetwork
    ? {
        chainId: props.walletNetwork.chainId,
        name: readWalletNetworkName(props.walletNetwork.provider, props.walletNetwork.chainId) ?? '???',
      }
    : undefined;

  return (
    <NetworkSelectionDialog
      open={props.open}
      networks={orderedNetworks}
      selectedKey={selected?.key}
      selectedLabel={t('Current network')}
      unsupportedCurrentNetwork={unsupportedCurrentNetwork}
      onPreload={props.onPreload}
      onClose={props.onClose}
      onSelect={props.onSelect}
    />
  );
}
