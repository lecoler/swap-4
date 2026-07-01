import type { QuoteRequestContext, QuoteSource } from './quote-source';

export type QuoteSourceLoader = () => Promise<QuoteSource> | QuoteSource;

export interface QuoteSourceRegistry {
  listSupported(context: QuoteRequestContext): Promise<QuoteSource[]>;
  select(context: QuoteRequestContext): Promise<QuoteSource | undefined>;
}

async function loadSource(loader: QuoteSourceLoader): Promise<QuoteSource> {
  return await loader();
}

export function createQuoteSourceRegistry(loaders: QuoteSourceLoader[]): QuoteSourceRegistry {
  return {
    async listSupported(context) {
      const supported: QuoteSource[] = [];
      for (const loader of loaders) {
        const source = await loadSource(loader);
        if (await source.supports(context)) supported.push(source);
      }
      return supported.sort((a, b) => b.priority - a.priority);
    },
    async select(context) {
      const [source] = await this.listSupported(context);
      return source;
    },
  };
}
