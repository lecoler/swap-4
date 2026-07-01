import { t } from '../../shared/i18n';
import { getSelectableNetworks, type SelectableNetwork } from '../../config/networks';
import { SwapLoadingPreview } from './SwapLoadingPreview';

interface NetworkKindDialogProps {
  onSelect: (network: SelectableNetwork) => void;
}

export function NetworkKindDialog(props: NetworkKindDialogProps) {
  return (
    <SwapLoadingPreview>
      <div class="network-kind-dialog" role="dialog" aria-modal="true" aria-labelledby="network-kind-title">
        <div class="network-kind-head">
          <h1 id="network-kind-title">{t('Choose network type')}</h1>
          <p>{t('Both EVM and Solana wallets were detected. Choose which environment to use.')}</p>
        </div>
        <div class="network-kind-list" role="list">
          {getSelectableNetworks().map((network) => (
            <button
              class="network-kind-item"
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
              <span class="chevron-icon" aria-hidden="true" />
            </button>
          ))}
        </div>
      </div>
    </SwapLoadingPreview>
  );
}
