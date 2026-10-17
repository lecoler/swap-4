import { defineConfig } from 'vitest/config';
export default defineConfig(({ mode }) => ({ define: { __DEV_EVENT_LOG__: 'false' }, test: { environment: 'jsdom',
  env: { AGGREGATOR_TEST_DEPLOYED: mode === 'deployed' ? '1' : '0' },
  include: ['ca/swap/bsc/test/frontend-chain.test.ts', 'ca/swap/bsc/test/leg-selection.chain.test.ts'], testTimeout: 180000, hookTimeout: 120000, maxWorkers: 1 } }));
