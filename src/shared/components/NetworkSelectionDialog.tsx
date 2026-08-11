import { getSelectableNetworks, type SelectableNetwork } from '../../config/networks';
import { t } from '../i18n';
import { BaseDialog } from './BaseDialog';
import { LoadingInline } from './LoadingInline';
import { NetworkWarningIcon } from './NetworkWarningIcon';

export interface UnsupportedCurrentEvmNetwork {
  chainId: number;
  name: string;
}

interface NetworkSelectionDialogProps {
  open: boolean;
  title?: string;
  networks?: SelectableNetwork[];
  selectedKey?: string;
  selectedLabel?: string;
  unsupportedCurrentNetwork?: UnsupportedCurrentEvmNetwork;
  status?: string;
  disabled?: boolean;
  deferIcons?: boolean;
  closeLabel?: string;
  onClose: () => void;
  onPreload?: (network: SelectableNetwork) => void;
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
      closeOnBackdrop={!props.disabled}
      closeDisabled={props.disabled}
      mobileHeight="tall"
      onClose={props.onClose}
    >
      <div class="network-kind-list network-selection-list" role="list">
        {props.unsupportedCurrentNetwork ? (
          <button
            class="network-kind-item network-selection-item selected"
            disabled
            aria-pressed="true"
            type="button"
          >
            <NetworkWarningIcon className="network-kind-icon network-warning-icon" />
            <span class="network-kind-copy">
              <strong>{props.unsupportedCurrentNetwork.name}</strong>
              <span>{t('Chain ID {{chainId}}', { chainId: props.unsupportedCurrentNetwork.chainId })}</span>
            </span>
            <span class="network-selection-trailing unsupported-network-status">
              <span class="status-pill">{props.selectedLabel ?? t('Current network')}</span>
              <span class="network-selection-unsupported">{t('Temporarily unsupported')}</span>
            </span>
          </button>
        ) : null}
        {networks.map((network) => {
          const selected = network.key === props.selectedKey;
          return (
            <button
              class={`network-kind-item network-selection-item${selected ? ' selected' : ''}`}
              disabled={props.disabled}
              aria-pressed={selected}
              key={network.key}
              type="button"
              onFocus={() => {
                if (!props.disabled) props.onPreload?.(network);
              }}
              onPointerDown={() => {
                if (!props.disabled) props.onPreload?.(network);
              }}
              onPointerEnter={() => {
                if (!props.disabled) props.onPreload?.(network);
              }}
              onClick={() => {
                if (!props.disabled) props.onSelect(network);
              }}
            >
              {props.deferIcons ? (
                <span class="network-kind-icon network-kind-icon-placeholder" aria-hidden="true" />
              ) : (
                <img class="network-kind-icon" src={network.iconSrc} alt="" />
              )}
              <span class="network-kind-copy">
                <strong>{network.name}</strong>
                <span>
                  {network.networkKind === 'evm'
                    ? t('Chain ID {{chainId}}', { chainId: network.chainId })
                    : 'Solana'}
                </span>
              </span>
              {selected && props.selectedLabel ? (
                <span class="network-selection-trailing">
                  <span class="status-pill">{props.selectedLabel}</span>
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
      {props.status ? (
        <div class="network-selection-status-row">
          <span>{props.status}</span>
          <LoadingInline label={props.status} />
        </div>
      ) : null}
    </BaseDialog>
  );
}
