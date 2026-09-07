import { createLazyModuleLoader } from '../../../../../shared/async/lazy-module';
import type { QuoteSource } from '../../../domains/quotes/quote-source';
import type { SwapQuoteSource, TradeMode } from './types';

/** 使用原有报价源选择结果；仅在活跃报价开始时并行预热按钮模块。 */
export function registerTradeMode(source: QuoteSource, loader: () => Promise<TradeMode>): SwapQuoteSource {
  const loadMode = createLazyModuleLoader(loader);
  const quote = source.quote.bind(source);
  return Object.assign(source, {
    loadMode,
    quote: (...args: Parameters<QuoteSource['quote']>) => {
      if (args[0].account) void loadMode().catch(() => undefined);
      return quote(...args);
    },
  });
}
