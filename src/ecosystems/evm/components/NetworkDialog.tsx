import type { AppChain } from '../config/chains';
import { getSelectableNetworks, type SelectableNetwork } from '../../../config/networks';
import { NetworkSelectionDialog } from '../../../shared/components/NetworkSelectionDialog';
import { t } from '../../../shared/i18n';

interface NetworkDialogProps {
  open: boolean;
  chains: AppChain[];
  chainId: number;
  onPreload?: (network: SelectableNetwork) => void;
  onClose: () => void;
  onSelect: (network: SelectableNetwork) => void;
}

export function NetworkDialog(props: NetworkDialogProps) {
  const chainsById = new Map(props.chains.map((chain) => [chain.id, chain]));
  const visibleNetworks = getSelectableNetworks().filter(
    (network) => network.networkKind === 'solana' || chainsById.has(network.chainId),
  );
  const selected = visibleNetworks.find((network) => network.networkKind === 'evm' && network.chainId === props.chainId);

  return (
    <NetworkSelectionDialog
      open={props.open}
      networks={visibleNetworks}
      selectedKey={selected?.key}
      selectedLabel={t('Current network')}
      onPreload={props.onPreload}
      onClose={props.onClose}
      onSelect={props.onSelect}
    />
  );
}
