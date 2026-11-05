import { t } from '../../../../../../shared/i18n';
import { ADAPTER_CONFIG_CHANGED, type QuoteConfigError } from '../../../../domains/swap-aggregator/adapter-config';

export function quoteConfigMessage(error: QuoteConfigError): string {
  return error.message === ADAPTER_CONFIG_CHANGED
    ? t('Quoting has been updated. Please refresh the page and request a new quote.')
    : t('Unable to load quote configuration. Please refresh the page and try again.');
}
