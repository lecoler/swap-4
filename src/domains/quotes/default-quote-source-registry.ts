import type { InternalPoolKind } from './internal/internal-pool-types';
import { createLazyQuoteSource } from './lazy-quote-source';
import { NativeWrapQuoteSource } from './native-wrap/native-wrap-quote-source';
import { createQuoteSourceRegistry } from './quote-source-registry';
import type { QuoteRequestContext } from './quote-source';
import { RouteFiOnchainQuoteSource } from './routefi-onchain-quote-source';

async function supportsInternalPool(kind: InternalPoolKind, context: QuoteRequestContext) {
  const { resolveInternalPool } = await import('./internal/internal-pool-resolver');
  return Boolean(await resolveInternalPool(kind, context));
}

export function createDefaultQuoteSourceRegistry() {
  return createQuoteSourceRegistry([
    () => new NativeWrapQuoteSource(),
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
    () => new RouteFiOnchainQuoteSource(),
  ]);
}
