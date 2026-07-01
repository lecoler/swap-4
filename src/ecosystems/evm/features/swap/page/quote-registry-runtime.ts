import { createDefaultQuoteSourceRegistry } from '../../../domains/quotes/default-quote-source-registry';
import type { QuoteSourceRegistry } from '../../../domains/quotes/quote-source-registry';

let registry: QuoteSourceRegistry | undefined;

export function getSwapQuoteRegistry(): QuoteSourceRegistry {
  registry ??= createDefaultQuoteSourceRegistry();
  return registry;
}
