import { registerTradeMode } from './register-trade-mode';
import type { SwapQuoteSource } from './types';

import { createLazyQuoteSource } from '../../../domains/quotes/lazy-quote-source';
import { NativeWrapQuoteSource } from '../../../domains/quotes/native-wrap/native-wrap-quote-source';
import { createQuoteSourceRegistry } from '../../../domains/quotes/quote-source-registry';
import { isAggregatorChain } from '../../../domains/swap-aggregator/chain-support';
import { execution as aggregatorExecution } from '../../../domains/swap-aggregator/trade-execution-adapter';
import { aggregatorMarketDetails } from './swap-aggregator/market-details';
import { startPageQuoteConfig } from './swap-aggregator/page-quote-config';

export function createDefaultQuoteSourceRegistry() {
  void startPageQuoteConfig().catch(() => undefined);
  return createQuoteSourceRegistry<SwapQuoteSource>([
    () => Object.assign(new NativeWrapQuoteSource(), {
      execution: {
        async buildFinalQuote(input: import('../../../domains/trading/trade-adapter').BuildTradeInput) {
          const { buildNativeWrapFinalQuote } = await import('../../../domains/quotes/native-wrap/native-wrap-final-quote');
          return buildNativeWrapFinalQuote({
            chainId: input.chainId,
            inputToken: input.inputToken,
            outputToken: input.outputToken,
            inputAmount: input.quote.inputAmount ?? '0',
            account: input.account,
          });
        },
      },
    }),
    () =>
      registerTradeMode(createLazyQuoteSource({
        id: 'external:swap-aggregator', name: 'Swap Aggregator', priority: 300, execution: aggregatorExecution, selection: true,
        supports: (context) => isAggregatorChain(context.chainId),
        load: () => import('./swap-aggregator/quote-source').then((module) => module.createAggregatorModeQuoteSource()),
      }), () => import('./swap-aggregator'), aggregatorMarketDetails),
  ]);
}
