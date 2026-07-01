import type { AppChain } from '../config/chains';
import { getSelectableEvmNetworks } from '../../../config/networks';
import { t } from '../../../shared/i18n';
import { BaseDialog } from './BaseDialog';

interface NetworkDialogProps {
  open: boolean;
  chains: AppChain[];
  chainId: number;
  onClose: () => void;
  onSelect: (chainId: number) => void;
}

export function NetworkDialog(props: NetworkDialogProps) {
  const chainsById = new Map(props.chains.map((chain) => [chain.id, chain]));
  const visibleNetworks = getSelectableEvmNetworks().flatMap((network) => {
    const chain = chainsById.get(network.chainId);
    return chain ? [{ chain, network }] : [];
  });
  return (
    <BaseDialog
      open={props.open}
      title={t('Select network')}
      closeLabel={t('Close')}
      panelClassName="network-dialog"
      onClose={props.onClose}
    >
      <div class="token-list network-list">
        {visibleNetworks.map(({ chain, network }) => {
          const selected = chain.id === props.chainId;
          return (
            <button
              class={`token-item network-item${selected ? ' selected' : ''}`}
              key={chain.id}
              type="button"
              onClick={() => props.onSelect(chain.id)}
            >
              <span class="item-main">
                <img class="asset-icon" src={network.iconSrc} alt="" />
                <span class="network-copy">
                  <strong>{network.name}</strong>
                  <div class="muted">{t('Chain ID {{chainId}}', { chainId: chain.id })}</div>
                </span>
              </span>
              {selected ? <span class="status-pill">{t('Current network')}</span> : null}
            </button>
          );
        })}
      </div>
    </BaseDialog>
  );
}
