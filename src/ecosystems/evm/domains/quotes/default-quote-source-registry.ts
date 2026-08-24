import type { InternalPoolKind } from './internal/internal-pool-types';
import { createLazyQuoteSource } from './lazy-quote-source';
import { isUnifiedSwapChain } from '../unified/core/chain-engine';
import { NativeWrapQuoteSource } from './native-wrap/native-wrap-quote-source';
import { createQuoteSourceRegistry } from './quote-source-registry';
import type { QuoteRequestContext } from './quote-source';

function legacySourceAllowed(context: QuoteRequestContext): boolean {
  return import.meta.env.MODE === 'test' || !isUnifiedSwapChain(context.chainId);
}

async function supportsInternalPool(kind: InternalPoolKind, context: QuoteRequestContext) {
  if (!legacySourceAllowed(context)) return false;
  const { resolveInternalPool } = await import('./internal/internal-pool-resolver');
  return Boolean(await resolveInternalPool(kind, context));
}

export function createDefaultQuoteSourceRegistry() {
  return createQuoteSourceRegistry([
    () => new NativeWrapQuoteSource(),
    ...(import.meta.env.MODE === 'test' ? [] : [() =>
      createLazyQuoteSource({
        id: 'unified-v7',
        name: 'Unified Single Plan V7',
        priority: 200,
        supports: (context) => isUnifiedSwapChain(context.chainId),
        load: () => import('../unified/versions/single-plan-v7/quote-source')
          .then((module) => new module.UnifiedSinglePlanV7QuoteSource()),
      })]),
    () =>
      createLazyQuoteSource({
        id: 'fourmeme',
        name: 'FourMeme',
        priority: 100,
        supports: (context) => supportsInternalPool('fourmeme', context),
        load: () => import('./internal/fourmeme-quote-source').then((module) => new module.FourMemeQuoteSource()),
      }),
    () =>
      createLazyQuoteSource({
        id: 'flap',
        name: 'Flap',
        priority: 90,
        supports: (context) => supportsInternalPool('flap', context),
        load: () => import('./internal/flap-quote-source').then((module) => new module.FlapQuoteSource()),
      }),
    () =>
      createLazyQuoteSource({
        id: 'openfour',
        name: 'OpenFour',
        priority: 95,
        supports: (context) => supportsInternalPool('openfour', context),
        load: () => import('./internal/openfour-quote-source').then((module) => new module.OpenFourQuoteSource()),
      }),
    () =>
      createLazyQuoteSource({
        id: 'cheese',
        name: 'Cheese',
        priority: 85,
        supports: (context) => supportsInternalPool('cheese', context),
        load: () => import('./internal/cheese-quote-source').then((module) => new module.CheeseQuoteSource()),
      }),
    () =>
      createLazyQuoteSource({
        id: 'evm-v2-child',
        name: 'V2 Router',
        priority: 20,
        supports: (context) => legacySourceAllowed(context) && import('./v2-child/v2-child-quote-source')
          .then((module) => module.supportsV2ChildQuote(context)),
        load: () => import('./v2-child/v2-child-quote-source')
          .then((module) => new module.V2ChildQuoteSource()),
      }),
    () => createLazyQuoteSource({
      id: 'routefi',
      name: 'RouteFi Onchain',
      priority: 10,
      supports: (context) => legacySourceAllowed(context) && import('./routefi-onchain-quote-source')
        .then((module) => new module.RouteFiOnchainQuoteSource().supports(context)),
      load: () => import('./routefi-onchain-quote-source')
        .then((module) => new module.RouteFiOnchainQuoteSource()),
    }),
  ]);
}
