import type { QuoteRequestContext, QuoteRequestOptions, QuoteResult, QuoteSource, QuoteSourceId } from './quote-source';

interface LazyQuoteSourceOptions {
  id: QuoteSourceId;
  name: string;
  priority: number;
  execution?: QuoteSource['execution'];
  selection?: boolean;
  supports: (context: QuoteRequestContext) => boolean | Promise<boolean>;
  load: () => Promise<QuoteSource>;
}

export function createLazyQuoteSource(options: LazyQuoteSourceOptions): QuoteSource {
  let sourcePromise: Promise<QuoteSource> | undefined;
  const load = () => {
    sourcePromise ??= options.load();
    return sourcePromise;
  };
  return {
    id: options.id,
    name: options.name,
    priority: options.priority,
    execution: options.execution,
    selection: options.selection ? {
      async readRate(context) { return (await load()).selection?.readRate(context); },
      async warmup(context, selectionOptions) { await (await load()).selection?.warmup(context, selectionOptions); },
    } : undefined,
    supports: options.supports,
    async quote(context: QuoteRequestContext, quoteOptions: QuoteRequestOptions): Promise<QuoteResult> {
      const source = await load();
      return source.quote(context, quoteOptions);
    },
  };
}
