import type { RouteFiClient } from '../routefi/client';
import { detectInternalPoolCandidate } from './internal/internal-pool-detector';
import type { InternalPoolKind } from './internal/internal-pool-types';
import { createLazyQuoteSource } from './lazy-quote-source';
import { createQuoteSourceRegistry } from './quote-source-registry';
import { RouteFiQuoteSource } from './routefi-quote-source';

async function supportsInternalPool(kind: InternalPoolKind, context: Parameters<typeof detectInternalPoolCandidate>[1]) {
  if (!detectInternalPoolCandidate(kind, context)) return false;
  const { resolveInternalPool } = await import('./internal/internal-pool-resolver');
  return Boolean(await resolveInternalPool(kind, context));
}

export function createDefaultQuoteSourceRegistry(routeFiClient: RouteFiClient) {
  return createQuoteSourceRegistry([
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
    () => new RouteFiQuoteSource(routeFiClient),
  ]);
}
