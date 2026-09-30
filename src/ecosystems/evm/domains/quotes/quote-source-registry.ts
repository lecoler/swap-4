import type { QuoteRequestContext, QuoteSource, QuoteSourceId } from './quote-source';

export type QuoteSourceLoader<T extends QuoteSource = QuoteSource> = () => Promise<T> | T;

export interface QuoteSourceRegistry<T extends QuoteSource = QuoteSource> {
  get(sourceId: QuoteSourceId): Promise<T | undefined>;
  /** 仅加载来源声明，不调用 supports 或报价。 */
  list(): Promise<T[]>;
  listSupported(context: QuoteRequestContext): Promise<T[]>;
  select(context: QuoteRequestContext): Promise<T | undefined>;
}

async function loadSource<T extends QuoteSource>(loader: QuoteSourceLoader<T>): Promise<T> {
  return await loader();
}

export function createQuoteSourceRegistry<T extends QuoteSource>(loaders: QuoteSourceLoader<T>[]): QuoteSourceRegistry<T> {
  const sources = loaders.map((loader) => {
    let pending: Promise<T> | undefined;
    return () => pending ??= loadSource(loader).catch((error) => {
      pending = undefined;
      throw error;
    });
  });
  return {
    async list() {
      return (await Promise.all(sources.map((load) => load()))).sort((a, b) => b.priority - a.priority);
    },
    async get(sourceId) {
      for (const load of sources) {
        const source = await load();
        if (source.id === sourceId) return source;
      }
      return undefined;
    },
    async listSupported(context) {
      const supported: T[] = [];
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
