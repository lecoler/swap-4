import { defineConfig } from 'vitest/config';
export default defineConfig({ define: { __DEV_EVENT_LOG__: 'false' }, test: {
  environment: 'node', include: ['ca/swap/shared/test/fast-path.chain.test.ts'],
  maxWorkers: 1, testTimeout: 1_800_000,
} });
