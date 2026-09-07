import type { QuoteRequestContext, QuoteSource, QuoteSourceId } from './quote-source';

export type QuoteSourceLoader = () => Promise<QuoteSource> | QuoteSource;

export interface QuoteSourceRegistry {
  get(sourceId: QuoteSourceId): Promise<QuoteSource | undefined>;
  listSupported(context: QuoteRequestContext): Promise<QuoteSource[]>;
  select(context: QuoteRequestContext): Promise<QuoteSource | undefined>;
}

async function loadSource(loader: QuoteSourceLoader): Promise<QuoteSource> {
  return await loader();
}

export function createQuoteSourceRegistry(loaders: QuoteSourceLoader[]): QuoteSourceRegistry {
  const sources = loaders.map((loader) => {
    let pending: Promise<QuoteSource> | undefined;
    return () => pending ??= loadSource(loader).catch((error) => {
      pending = undefined;
      throw error;
    });
  });
  return {
    async get(sourceId) {
      for (const load of sources) {
        const source = await load();
        if (source.id === sourceId) return source;
      }
      return undefined;
    },
    async listSupported(context) {
      const supported: QuoteSource[] = [];
      for (const loader of sources) {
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
