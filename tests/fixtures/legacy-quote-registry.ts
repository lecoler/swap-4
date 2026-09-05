import { createLazyQuoteSource } from '../../src/ecosystems/evm/domains/quotes/lazy-quote-source';
import { NativeWrapQuoteSource } from '../../src/ecosystems/evm/domains/quotes/native-wrap/native-wrap-quote-source';
import { createQuoteSourceRegistry } from '../../src/ecosystems/evm/domains/quotes/quote-source-registry';
import { resolveInternalPool } from '../../src/ecosystems/evm/domains/quotes/internal/internal-pool-resolver';

/** Historical adapter regression harness; never registered by the shipped app. */
export function createLegacyQuoteSourceRegistry() {
  return createQuoteSourceRegistry([
    () => new NativeWrapQuoteSource(),
    () => createLazyQuoteSource({
      id: 'fourmeme', name: 'FourMeme', priority: 100,
      supports: async (context) => Boolean(await resolveInternalPool('fourmeme', context)),
      load: () => import('../../src/ecosystems/evm/domains/quotes/internal/fourmeme-quote-source').then((module) => new module.FourMemeQuoteSource()),
    }),
    () => createLazyQuoteSource({
      id: 'openfour', name: 'OpenFour', priority: 95,
      supports: async (context) => Boolean(await resolveInternalPool('openfour', context)),
      load: () => import('../../src/ecosystems/evm/domains/quotes/internal/openfour-quote-source').then((module) => new module.OpenFourQuoteSource()),
    }),
    () => createLazyQuoteSource({
      id: 'flap', name: 'Flap', priority: 90,
      supports: async (context) => Boolean(await resolveInternalPool('flap', context)),
      load: () => import('../../src/ecosystems/evm/domains/quotes/internal/flap-quote-source').then((module) => new module.FlapQuoteSource()),
    }),
    () => createLazyQuoteSource({
      id: 'cheese', name: 'Cheese', priority: 85,
      supports: async (context) => Boolean(await resolveInternalPool('cheese', context)),
      load: () => import('../../src/ecosystems/evm/domains/quotes/internal/cheese-quote-source').then((module) => new module.CheeseQuoteSource()),
    }),
    () => createLazyQuoteSource({
      id: 'evm-v2-child', name: 'V2 Router', priority: 20,
      supports: (context) => import('../../src/ecosystems/evm/domains/quotes/v2-child/v2-child-quote-source').then((module) => module.supportsV2ChildQuote(context)),
      load: () => import('../../src/ecosystems/evm/domains/quotes/v2-child/v2-child-quote-source').then((module) => new module.V2ChildQuoteSource()),
    }),
    () => createLazyQuoteSource({
      id: 'routefi', name: 'RouteFi Onchain', priority: 10,
      supports: (context) => import('../../src/ecosystems/evm/domains/quotes/routefi-onchain-quote-source').then((module) => new module.RouteFiOnchainQuoteSource().supports(context)),
      load: () => import('../../src/ecosystems/evm/domains/quotes/routefi-onchain-quote-source').then((module) => new module.RouteFiOnchainQuoteSource()),
    }),
  ]);
}
