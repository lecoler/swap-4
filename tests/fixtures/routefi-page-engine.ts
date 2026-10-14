import './legacy-bsc-profile';
import { vi } from 'vitest';

// Isolate common page orchestration against a RouteFi engine using the original
// 18-decimal token fixtures. Actual BSC routing is tested separately without this
// override in production-swap-engines and the deployed aggregator integration suite.
vi.mock('../../src/ecosystems/evm/domains/unified/core/chain-engine', () => ({
  getEvmSwapEngine: () => 'legacy' as const,
  isUnifiedSwapChain: () => false,
  isUnifiedSwapRuntime: () => false,
}));
vi.mock('../../src/ecosystems/evm/domains/quotes/internal/aggregator/bsc-internal-aggregator-config', () => ({
  loadBscInternalAggregatorProfile: async () => ({ enabled: false }),
}));
vi.mock('../../src/ecosystems/evm/features/swap/modes/default-quote-source-registry', async (importOriginal) => {
  const { createQuoteSourceRegistry } = await import('../../src/ecosystems/evm/domains/quotes/quote-source-registry');
  const actual = await importOriginal<typeof import('../../src/ecosystems/evm/features/swap/modes/default-quote-source-registry')>();
  return { createDefaultQuoteSourceRegistry: () => {
    const registered = actual.createDefaultQuoteSourceRegistry();
    return createQuoteSourceRegistry([
      async () => (await registered.get('native-wrap'))!,
      async () => (await registered.get('routefi'))!,
    ]);
  } };
});
