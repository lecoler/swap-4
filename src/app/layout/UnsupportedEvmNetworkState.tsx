import { useState } from 'preact/hooks';
import {
  getSelectableEvmNetworks,
  getSelectableNetworks,
  type SelectableNetwork,
} from '../../config/networks';
import { NetworkSelectionDialog } from '../../shared/components/NetworkSelectionDialog';
import { t } from '../../shared/i18n';
import type { Locale } from '../../shared/i18n';
import { AppStateShell } from './AppStateShell';

interface UnsupportedEvmNetworkStateProps {
  locale: Locale;
  onLocaleChange: (locale: Locale) => void;
  onSelectNetwork: (network: SelectableNetwork) => void;
  onRetry: () => void;
}

export function UnsupportedEvmNetworkState(props: UnsupportedEvmNetworkStateProps) {
  const [networkDialogOpen, setNetworkDialogOpen] = useState(false);
  const bscNetwork = getSelectableEvmNetworks().find((network) => network.chainId === 56);

  const selectNetwork = (network: SelectableNetwork) => {
    setNetworkDialogOpen(false);
    props.onSelectNetwork(network);
  };

  return (
    <AppStateShell
      title={t('Unsupported EVM network')}
      description={t(
        'The current wallet network is not available. Enter BSC, choose another network, or retry after switching your wallet network. You do not need to clear browser data.',
      )}
      locale={props.locale}
      onLocaleChange={props.onLocaleChange}
    >
      <div class="app-network-state-actions">
        {bscNetwork ? (
          <button class="button primary" type="button" onClick={() => selectNetwork(bscNetwork)}>
            {t('Enter BSC')}
          </button>
        ) : null}
        <button class="button" type="button" onClick={() => setNetworkDialogOpen(true)}>
          {t('Choose another network')}
        </button>
        <button class="button ghost" type="button" onClick={props.onRetry}>
          {t('Retry wallet detection')}
        </button>
      </div>

      <NetworkSelectionDialog
        open={networkDialogOpen}
        networks={getSelectableNetworks()}
        onClose={() => setNetworkDialogOpen(false)}
        onSelect={selectNetwork}
      />
    </AppStateShell>
  );
}
