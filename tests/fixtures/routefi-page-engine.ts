import { vi } from 'vitest';

// Isolate common page orchestration against a RouteFi engine using the original
// 18-decimal token fixtures. Actual BSC routing is tested separately without this
// override in swap-page-unified and the Unified integration suites.
vi.mock('../../src/ecosystems/evm/domains/unified/core/chain-engine', () => ({
  getEvmSwapEngine: () => 'legacy' as const,
  isUnifiedSwapChain: () => false,
  isUnifiedSwapRuntime: () => false,
}));
vi.mock('../../src/ecosystems/evm/domains/quotes/internal/aggregator/bsc-internal-aggregator-config', () => ({
  loadBscInternalAggregatorProfile: async () => ({ enabled: false }),
}));
vi.mock('../../src/ecosystems/evm/domains/quotes/default-quote-source-registry', async () => {
  const { createQuoteSourceRegistry } = await import('../../src/ecosystems/evm/domains/quotes/quote-source-registry');
  const { NativeWrapQuoteSource } = await import('../../src/ecosystems/evm/domains/quotes/native-wrap/native-wrap-quote-source');
  const { RouteFiOnchainQuoteSource } = await import('../../src/ecosystems/evm/domains/quotes/routefi-onchain-quote-source');
  return { createDefaultQuoteSourceRegistry: () => createQuoteSourceRegistry([
    () => new NativeWrapQuoteSource(), () => new RouteFiOnchainQuoteSource(),
  ]) };
});
