import { expect, it, vi } from 'vitest';

// Evaluating either entry must not pull another engine or internal detail readers
// onto the standard Unified path. These factories fail only if actually imported.
vi.mock('../../src/ecosystems/evm/domains/quotes/routefi-onchain-quote-source', () => {
  throw new Error('RouteFi source evaluated on Unified startup');
});
vi.mock('../../src/ecosystems/evm/domains/quotes/internal/aggregator/bsc-internal-aggregator-details', () => {
  throw new Error('Legacy detail readers evaluated on ordinary Unified startup');
});
vi.mock('../../src/ecosystems/evm/features/swap/page/swap-readiness-runtime', () => {
  throw new Error('Readiness evaluated before it is requested');
});
vi.mock('../../src/ecosystems/evm/features/swap/page/swap-price-refresh-runtime', () => {
  throw new Error('Price refresh evaluated before it is requested');
});

it('loads quote entry points without eagerly evaluating unrelated refresh stages', async () => {
  const [refresh, unified] = await Promise.all([
    import('../../src/ecosystems/evm/features/swap/page/swap-refresh-runtime'),
    import('../../src/ecosystems/evm/domains/unified/versions/single-plan-v7/quote-source'),
  ]);
  expect(typeof refresh.runSwapRefreshRuntime).toBe('function');
  expect(typeof unified.UnifiedSinglePlanV7QuoteSource).toBe('function');
});
