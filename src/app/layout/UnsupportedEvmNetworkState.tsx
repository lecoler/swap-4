import { t } from '../../shared/i18n';

export function UnsupportedEvmNetworkState() {
  return (
    <section class="app-probe-shell">
      <div class="app-network-state">
        <h1>{t('Unsupported EVM network')}</h1>
        <p>{t('Please switch your wallet to BSC and refresh this page.')}</p>
      </div>
    </section>
  );
}
