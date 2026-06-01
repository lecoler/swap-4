import type { AppChain } from '../config/chains';
import { getChainAsset } from '../assets/asset-manifest';
import { t } from '../i18n';

interface NetworkDialogProps {
  open: boolean;
  chains: AppChain[];
  chainId: number;
  onClose: () => void;
  onSelect: (chainId: number) => void;
}

export function NetworkDialog(props: NetworkDialogProps) {
  if (!props.open) return null;
  return (
    <div class="dialog-backdrop" role="dialog" aria-label={t('network.title')}>
      <div class="dialog network-dialog">
        <div class="dialog-header">
          <h2>{t('network.title')}</h2>
          <button class="icon-button" type="button" onClick={props.onClose} aria-label="关闭">
            x
          </button>
        </div>
        <div class="token-list">
          {props.chains.map((chain) => {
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
                  <span>
                    <strong>{chain.name}</strong>
                    <div class="muted">{t('network.chainId', { chainId: chain.id })}</div>
                  </span>
                </span>
                {selected ? <span class="status-pill">{t('network.current')}</span> : null}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
