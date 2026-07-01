import { t } from '../../shared/i18n';

export function SolanaUnsupportedState() {
  return (
    <section class="app-probe-shell">
      <div class="app-network-state">
        <h1>{t('Solana is not supported yet')}</h1>
        <p>{t('A Solana wallet was detected, but this version only supports the EVM swap experience.')}</p>
      </div>
    </section>
  );
}

