import { expect, it, vi } from 'vitest';

// 新模式入口不加载旧报价引擎、旧发行详情或尚未触发的刷新阶段。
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
  const [refresh, aggregator] = await Promise.all([
    import('../../src/ecosystems/evm/features/swap/page/swap-refresh-runtime'),
    import('../../src/ecosystems/evm/features/swap/modes/swap-aggregator/quote-source'),
  ]);
  expect(typeof refresh.runSwapRefreshRuntime).toBe('function');
  expect(typeof aggregator.createAggregatorModeQuoteSource).toBe('function');
});
