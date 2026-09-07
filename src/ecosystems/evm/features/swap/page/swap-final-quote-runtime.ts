import type { FinalQuote } from '../../../domains/trading/types';
import type { BuildTradeInput } from '../../../domains/trading/trade-adapter';
import type { QuoteSourceRegistry } from '../../../domains/quotes/quote-source-registry';
import { getSwapQuoteRegistry } from './quote-registry-runtime';

export type BuildFinalQuoteForSourceInput = BuildTradeInput;

export async function buildFinalQuoteForSource(
  input: BuildTradeInput,
  registry: QuoteSourceRegistry = getSwapQuoteRegistry(),
): Promise<FinalQuote> {
  const source = await registry.get(input.quote.sourceId);
  if (!source?.execution) throw new Error('Unsupported quote source');
  return source.execution.buildFinalQuote(input);
}
