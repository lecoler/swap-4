import { defineConfig } from 'vitest/config';

export default defineConfig({
  define: { __DEV_EVENT_LOG__: 'false' },
  test: {
    environment: 'jsdom', include: ['ca/swap/robinhood/test/frontend-chain.test.ts', 'ca/swap/robinhood/test/launchpad-frontend.test.ts'],
    testTimeout: 300_000, hookTimeout: 300_000, maxWorkers: 1,
  },
});
