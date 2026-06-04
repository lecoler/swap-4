import type { RouteFiClient } from '../routefi/client';
import { detectInternalPool } from './internal/internal-pool-detector';
import { createLazyQuoteSource } from './lazy-quote-source';
import { createQuoteSourceRegistry } from './quote-source-registry';
import { RouteFiQuoteSource } from './routefi-quote-source';

export function createDefaultQuoteSourceRegistry(routeFiClient: RouteFiClient) {
  return createQuoteSourceRegistry([
    () =>
      createLazyQuoteSource({
        id: 'fourmeme',
        name: 'FourMeme',
        priority: 100,
        supports: (context) =>
          detectInternalPool({
            chainId: context.chainId,
            inputToken: context.inputToken,
            outputToken: context.outputToken,
          })?.kind === 'fourmeme',
        load: () => import('./internal/fourmeme-quote-source').then((module) => new module.FourMemeQuoteSource()),
      }),
    () =>
      createLazyQuoteSource({
        id: 'flap',
        name: 'Flap',
        priority: 90,
        supports: (context) =>
          detectInternalPool({
            chainId: context.chainId,
            inputToken: context.inputToken,
            outputToken: context.outputToken,
          })?.kind === 'flap',
        load: () => import('./internal/flap-quote-source').then((module) => new module.FlapQuoteSource()),
      }),
    () => new RouteFiQuoteSource(routeFiClient),
  ]);
}
