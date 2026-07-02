import type { AppChain } from '../config/chains';
import { getSelectableEvmNetworks, type SelectableEvmNetwork } from '../../../config/networks';
import { NetworkSelectionDialog } from '../../../shared/components/NetworkSelectionDialog';
import { t } from '../../../shared/i18n';

interface NetworkDialogProps {
  open: boolean;
  chains: AppChain[];
  chainId: number;
  onClose: () => void;
  onSelect: (chainId: number) => void;
}

export function NetworkDialog(props: NetworkDialogProps) {
  const chainsById = new Map(props.chains.map((chain) => [chain.id, chain]));
  const visibleNetworks = getSelectableEvmNetworks().filter((network) => chainsById.has(network.chainId));
  const selected = visibleNetworks.find((network) => network.chainId === props.chainId);

  const selectNetwork = (network: SelectableEvmNetwork) => {
    props.onSelect(network.chainId);
  };

  return (
    <NetworkSelectionDialog
      open={props.open}
      networks={visibleNetworks}
      selectedKey={selected?.key}
      selectedLabel={t('Current network')}
      onClose={props.onClose}
      onSelect={(network) => {
        if (network.networkKind === 'evm') selectNetwork(network);
      }}
    />
  );
}
