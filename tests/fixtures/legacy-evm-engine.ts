import { vi } from 'vitest';

// Explicit fixture for retained RouteFi/legacy-adapter regression suites using
// historical BSC token samples. Never import from global test setup: production
// BSC routing and its integration suites must select Unified by default.
vi.mock('../../src/ecosystems/evm/domains/unified/core/chain-engine', () => ({
  getEvmSwapEngine: () => 'legacy' as const,
  isUnifiedSwapChain: () => false,
  isUnifiedSwapRuntime: () => false,
}));

vi.mock('../../src/ecosystems/evm/domains/quotes/default-quote-source-registry', async () => {
  const { createLegacyQuoteSourceRegistry } = await import('./legacy-quote-registry');
  return { createDefaultQuoteSourceRegistry: createLegacyQuoteSourceRegistry };
});
