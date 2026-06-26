import type { AppChain } from '../config/chains';
import { getChainAsset } from '../assets/asset-manifest';
import { getSelectableChains } from '../config/chains';
import { t } from '../shared/i18n';
import { BaseDialog } from './BaseDialog';

interface NetworkDialogProps {
  open: boolean;
  chains: AppChain[];
  chainId: number;
  onClose: () => void;
  onSelect: (chainId: number) => void;
}

export function NetworkDialog(props: NetworkDialogProps) {
  const visibleChains = getSelectableChains(props.chains);
  return (
    <BaseDialog
      open={props.open}
      title={t('network.title')}
      closeLabel={t('common.close')}
      panelClassName="network-dialog"
      onClose={props.onClose}
    >
      <div class="token-list network-list">
        {visibleChains.map((chain) => {
          const asset = getChainAsset(chain.id);
          const selected = chain.id === props.chainId;
          return (
            <button
              class={`token-item network-item${selected ? ' selected' : ''}`}
              key={chain.id}
              type="button"
              onClick={() => props.onSelect(chain.id)}
            >
              <span class="item-main">
                <img class="asset-icon" src={asset.src} alt="" />
                <span class="network-copy">
                  <strong>{chain.name}</strong>
                  <div class="muted">{t('network.chainId', { chainId: chain.id })}</div>
                </span>
              </span>
              {selected ? <span class="status-pill">{t('network.current')}</span> : null}
            </button>
          );
        })}
      </div>
    </BaseDialog>
  );
}
