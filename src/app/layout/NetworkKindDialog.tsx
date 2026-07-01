import { t } from '../../shared/i18n';
import type { NetworkKind } from '../network/network-kind-persistence';

interface NetworkKindDialogProps {
  onSelect: (kind: NetworkKind) => void;
}

export function NetworkKindDialog(props: NetworkKindDialogProps) {
  return (
    <section class="app-probe-shell">
      <div class="app-network-state">
        <h1>{t('Choose network type')}</h1>
        <p>{t('Both EVM and Solana wallets were detected. Choose which environment to use.')}</p>
        <div class="network-kind-actions">
          <button class="button primary" type="button" onClick={() => props.onSelect('evm')}>
            {t('Use EVM')}
          </button>
          <button class="button secondary" type="button" onClick={() => props.onSelect('solana')}>
            {t('Use Solana')}
          </button>
        </div>
      </div>
    </section>
  );
}

