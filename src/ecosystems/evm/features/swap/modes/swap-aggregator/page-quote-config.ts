import { initializeQuoteConfig, QuoteConfigError, validateQuoteConfig } from '../../../../domains/swap-aggregator/adapter-config';
import { pinnedQuoteConfig } from '../../../../domains/swap-aggregator/quote-config-schema';

export const QUOTE_CONFIG_ENDPOINT = 'https://api.muskswap.ai/quote/config';
/** One shared page snapshot. Selection cancellation never aborts this request. */
export function startPageQuoteConfig(fetcher: typeof fetch = fetch): Promise<void> {
  return initializeQuoteConfig(async () => {
    const controller = new AbortController(), timeout = setTimeout(() => controller.abort(), 10_000);
    try {
      const response = await fetcher(QUOTE_CONFIG_ENDPOINT, { cache: 'no-store', signal: controller.signal });
      if (!response.ok) throw new QuoteConfigError('QUOTE_CONFIG_UNAVAILABLE');
      const text = await response.text();
      if (text.length > 64 * 1024) throw new QuoteConfigError('QUOTE_CONFIG_INVALID');
      return validateQuoteConfig(JSON.parse(text), pinnedQuoteConfig());
    } finally { clearTimeout(timeout); }
  });
}
