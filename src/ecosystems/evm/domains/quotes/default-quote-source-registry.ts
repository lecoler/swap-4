import { createLazyQuoteSource } from './lazy-quote-source';
import { isUnifiedSwapChain } from '../unified/core/chain-engine';
import { NativeWrapQuoteSource } from './native-wrap/native-wrap-quote-source';
import { createQuoteSourceRegistry } from './quote-source-registry';
import type { QuoteRequestContext } from './quote-source';

function legacySourceAllowed(context: QuoteRequestContext): boolean {
  return !isUnifiedSwapChain(context.chainId);
}

export function createDefaultQuoteSourceRegistry() {
  return createQuoteSourceRegistry([
    () => Object.assign(new NativeWrapQuoteSource(), {
      execution: {
        async buildFinalQuote(input: import('../trading/trade-adapter').BuildTradeInput) {
          const { buildNativeWrapFinalQuote } = await import('./native-wrap/native-wrap-final-quote');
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
      createLazyQuoteSource({
        id: 'unified-v7',
        name: 'Unified Single Plan V7',
        execution: {
          buildFinalQuote: (input) => import('../unified/core/trade-execution-adapter')
            .then(({ execution }) => execution.buildFinalQuote(input)),
        },
        priority: 200,
        supports: (context) => isUnifiedSwapChain(context.chainId),
        load: () => import('../unified/versions/single-plan-v7/quote-source')
          .then((module) => new module.UnifiedSinglePlanV7QuoteSource()),
      }),
    () =>
      createLazyQuoteSource({
        id: 'evm-v2-child',
        name: 'V2 Router',
        execution: {
          buildFinalQuote: (input) => import('./v2-child/trade-execution-adapter')
            .then(({ execution }) => execution.buildFinalQuote(input)),
        },
        priority: 20,
        supports: (context) => legacySourceAllowed(context) && import('./v2-child/v2-child-quote-source')
          .then((module) => module.supportsV2ChildQuote(context)),
        load: () => import('./v2-child/v2-child-quote-source')
          .then((module) => new module.V2ChildQuoteSource()),
      }),
    () => createLazyQuoteSource({
      id: 'routefi',
      name: 'RouteFi Onchain',
      execution: {
        buildFinalQuote: (input) => import('../routefi/onchain/trade-execution-adapter')
          .then(({ execution }) => execution.buildFinalQuote(input)),
      },
      priority: 10,
      supports: (context) => legacySourceAllowed(context) && import('./routefi-onchain-quote-source')
        .then((module) => new module.RouteFiOnchainQuoteSource().supports(context)),
      load: () => import('./routefi-onchain-quote-source')
        .then((module) => new module.RouteFiOnchainQuoteSource()),
    }),
  ]);
}
