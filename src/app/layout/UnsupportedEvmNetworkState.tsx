import { t } from '../../shared/i18n';
import type { Locale } from '../../shared/i18n';
import { AppStateShell } from './AppStateShell';

interface UnsupportedEvmNetworkStateProps {
  locale: Locale;
  onLocaleChange: (locale: Locale) => void;
}

export function UnsupportedEvmNetworkState(props: UnsupportedEvmNetworkStateProps) {
  return (
    <AppStateShell
      title={t('Unsupported EVM network')}
      description={t('Please switch your wallet to BSC and refresh this page.')}
      locale={props.locale}
      onLocaleChange={props.onLocaleChange}
    />
  );
}
