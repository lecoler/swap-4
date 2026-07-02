import { getSelectableNetworks, type SelectableNetwork } from '../../config/networks';
import { t } from '../i18n';
import { BaseDialog } from './BaseDialog';

interface NetworkSelectionDialogProps {
  open: boolean;
  title?: string;
  networks?: SelectableNetwork[];
  selectedKey?: string;
  selectedLabel?: string;
  closeLabel?: string;
  onClose: () => void;
  onSelect: (network: SelectableNetwork) => void;
}

export function NetworkSelectionDialog(props: NetworkSelectionDialogProps) {
  const title = props.title ?? t('Select network');
  const closeLabel = props.closeLabel ?? t('Close');
  const networks = props.networks ?? getSelectableNetworks();

  return (
    <BaseDialog
      open={props.open}
      title={title}
      closeLabel={closeLabel}
      panelClassName="network-kind-dialog network-selection-dialog"
      bodyClassName="network-selection-body"
      onClose={props.onClose}
    >
      <div class="network-kind-list network-selection-list" role="list">
        {networks.map((network) => {
          const selected = network.key === props.selectedKey;
          return (
            <button
              class={`network-kind-item network-selection-item${selected ? ' selected' : ''}`}
              key={network.key}
              type="button"
              onClick={() => props.onSelect(network)}
            >
              <img class="network-kind-icon" src={network.iconSrc} alt="" />
              <span class="network-kind-copy">
                <strong>{network.name}</strong>
                <span>
                  {network.networkKind === 'evm'
                    ? t('Chain ID {{chainId}}', { chainId: network.chainId })
                    : 'Solana'}
                </span>
              </span>
              <span class="network-selection-trailing">
                {selected && props.selectedLabel ? <span class="status-pill">{props.selectedLabel}</span> : null}
                <span class="chevron-icon" aria-hidden="true" />
              </span>
            </button>
          );
        })}
      </div>
    </BaseDialog>
  );
}
