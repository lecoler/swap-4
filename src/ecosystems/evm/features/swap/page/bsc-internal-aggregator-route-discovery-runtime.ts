import type { QuoteRequestContext } from '../../../domains/quotes/quote-source';
import type { InternalPoolMatch } from '../../../domains/quotes/internal/internal-pool-types';

export async function refreshBscInternalAggregatorBestRoute(input: {
  context: QuoteRequestContext;
  match: InternalPoolMatch;
  requestKey: string;
}): Promise<boolean> {
  const runtime = await import(
    '../../../domains/quotes/internal/aggregator/bsc-internal-aggregator-quote',
  );
  return runtime.refreshBscInternalAggregatorBestRoute(input);
}
