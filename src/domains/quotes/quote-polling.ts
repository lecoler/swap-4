import { t } from '../../shared/i18n';
import type { QuoteRequestContext, QuoteRequestOptions, QuoteResult } from './quote-source';
import type { QuoteSourceRegistry } from './quote-source-registry';

export const QUOTE_POLL_INTERVAL_MS = 1_500;
export const QUOTE_INPUT_IDLE_MS = 1500;

export interface QuotePollingState {
  enabled: boolean;
  pageVisible: boolean;
  hasActiveAmount: boolean;
  inputIdle: boolean;
  submitting: boolean;
  estimatedQuoteActive: boolean;
}

export function canPollQuote(state: QuotePollingState): boolean {
  return (
    state.enabled &&
    state.pageVisible &&
    state.hasActiveAmount &&
    state.inputIdle &&
    !state.submitting &&
    !state.estimatedQuoteActive
  );
}

export async function requestQuoteFromRegistry(
  registry: QuoteSourceRegistry,
  context: QuoteRequestContext,
  options: QuoteRequestOptions,
): Promise<QuoteResult> {
  const source = await registry.select(context);
  if (!source) throw new Error(t('No quote source is available.'));
  return source.quote(context, options);
}
