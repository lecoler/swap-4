import { t } from '../../shared/i18n';

export function DappBrowserRequiredState() {
  return (
    <section class="app-probe-shell">
      <div class="app-network-state">
        <h1>{t('Please open with a DApp browser')}</h1>
        <p>{t('No injected wallet network was detected. Open this page inside a wallet DApp browser to continue.')}</p>
      </div>
    </section>
  );
}

