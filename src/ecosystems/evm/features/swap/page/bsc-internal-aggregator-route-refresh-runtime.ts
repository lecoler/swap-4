import type { QuoteRequestContext, QuoteResult } from '../../../domains/quotes/quote-source';
import type { InternalPoolMatch } from '../../../domains/quotes/internal/internal-pool-types';

export async function refreshBscInternalAggregatorQuote(input: {
  context: QuoteRequestContext;
  match: InternalPoolMatch;
  requestKey: string;
  signal?: AbortSignal;
}): Promise<QuoteResult> {
  const { quoteBscInternalAggregatorOrOfficialFallback } = await import(
    '../../../domains/quotes/internal/aggregator/bsc-internal-aggregator-quote',
  );
  const result = await quoteBscInternalAggregatorOrOfficialFallback({
    ...input,
    enableBackgroundSeed: false,
  });
  if (!result) throw new Error('BSC_INTERNAL_AGGREGATOR_OFFICIAL_FALLBACK');
  return result;
}
