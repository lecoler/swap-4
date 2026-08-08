import { t } from '../../shared/i18n';
import type { Locale } from '../../shared/i18n';
import { AppStateShell } from './AppStateShell';

interface DappBrowserRequiredStateProps {
  locale: Locale;
  onLocaleChange: (locale: Locale) => void;
  onRetry: () => void;
}

export function DappBrowserRequiredState(props: DappBrowserRequiredStateProps) {
  return (
    <AppStateShell
      title={t('Please open with a DApp browser')}
      description={t('No injected wallet network was detected. Open this page inside a wallet DApp browser to continue.')}
      locale={props.locale}
      onLocaleChange={props.onLocaleChange}
    >
      <button class="button primary" type="button" onClick={props.onRetry}>
        {t('Retry')}
      </button>
    </AppStateShell>
  );
}
