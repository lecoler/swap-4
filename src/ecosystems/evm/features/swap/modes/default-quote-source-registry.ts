import { registerTradeMode } from './register-trade-mode';
import type { SwapQuoteSource } from './types';

import { createLazyQuoteSource } from '../../../domains/quotes/lazy-quote-source';
import { isUnifiedSwapChain } from '../../../domains/unified/core/chain-engine';
import { NativeWrapQuoteSource } from '../../../domains/quotes/native-wrap/native-wrap-quote-source';
import { createQuoteSourceRegistry } from '../../../domains/quotes/quote-source-registry';
import type { QuoteRequestContext } from '../../../domains/quotes/quote-source';
import { execution as unifiedExecution } from '../../../domains/unified/core/trade-execution-adapter';
import { execution as routeFiExecution } from '../../../domains/routefi/onchain/trade-execution-adapter';
import { execution as v2ChildExecution } from '../../../domains/quotes/v2-child/trade-execution-adapter';
import { isAggregatorChain } from '../../../domains/swap-aggregator/chain-support';
import { execution as aggregatorExecution } from '../../../domains/swap-aggregator/trade-execution-adapter';
import { aggregatorMarketDetails } from './swap-aggregator/market-details';

function legacySourceAllowed(context: QuoteRequestContext): boolean {
  return !isUnifiedSwapChain(context.chainId) && !isAggregatorChain(context.chainId);
}

export function createDefaultQuoteSourceRegistry() {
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
        supports: (context) => isAggregatorChain(context.chainId) && !context.internalIntent && !context.internalAggregatorIntent,
        load: () => import('./swap-aggregator/quote-source').then((module) => module.createAggregatorModeQuoteSource()),
      }), () => import('./swap-aggregator'), aggregatorMarketDetails),
    () =>
      registerTradeMode(createLazyQuoteSource({
        id: 'unified-v7',
        name: 'Unified Single Plan V7',
        execution: unifiedExecution,
        priority: 200,
        supports: (context) => isUnifiedSwapChain(context.chainId),
        load: () => import('../../../domains/unified/versions/single-plan-v7/quote-source')
          .then((module) => new module.UnifiedSinglePlanV7QuoteSource()),
      }), () => import('./unified')),
    () =>
      createLazyQuoteSource({
        id: 'evm-v2-child',
        name: 'V2 Router',
        execution: v2ChildExecution,
        priority: 20,
        supports: (context) => legacySourceAllowed(context) && import('../../../domains/quotes/v2-child/v2-child-quote-source')
          .then((module) => module.supportsV2ChildQuote(context)),
        load: () => import('../../../domains/quotes/v2-child/v2-child-quote-source')
          .then((module) => new module.V2ChildQuoteSource()),
      }),
    () => registerTradeMode(createLazyQuoteSource({
      id: 'routefi',
      name: 'RouteFi Onchain',
      execution: routeFiExecution,
      priority: 10,
      supports: (context) => legacySourceAllowed(context) && import('../../../domains/quotes/routefi-onchain-quote-source')
        .then((module) => new module.RouteFiOnchainQuoteSource().supports(context)),
      load: () => import('../../../domains/quotes/routefi-onchain-quote-source')
        .then((module) => new module.RouteFiOnchainQuoteSource()),
    }), () => import('./routefi')),
  ]);
}
