import { defineConfig } from 'vitest/config';
export default defineConfig(({ mode }) => ({
  define: { __DEV_EVENT_LOG__: 'false' },
  test: { environment: 'jsdom', include: ['ca/swap/xlayer/test/frontend-chain.test.ts'],
    env: { AGGREGATOR_TEST_CHAIN_ID: '196', AGGREGATOR_TEST_DEPLOYED: mode === 'deployed' ? '1' : '0' },
    testTimeout: 240_000, hookTimeout: 120_000, maxWorkers: 1 },
}));
