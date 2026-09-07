import { createDefaultQuoteSourceRegistry } from '../modes/default-quote-source-registry';
import type { QuoteSourceRegistry } from '../../../domains/quotes/quote-source-registry';
import type { SwapQuoteSource } from '../modes/types';

let registry: QuoteSourceRegistry<SwapQuoteSource> | undefined;

export function getSwapQuoteRegistry(): QuoteSourceRegistry<SwapQuoteSource> {
  registry ??= createDefaultQuoteSourceRegistry();
  return registry;
}
