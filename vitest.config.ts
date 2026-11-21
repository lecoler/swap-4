import { defineConfig } from 'vitest/config';

export default defineConfig({
  define: {
    __DEV_EVENT_LOG__: 'true',
    __BSC_LIMIT_ORDER_MIN_USD__: 20,
  },
  test: {
    environment: 'jsdom',
    globals: true,
    include: ['tests/unit/**/*.test.ts', 'tests/unit/**/*.test.tsx', 'tests/unit/**/*.test.mjs'],
    setupFiles: ['tests/setup.ts'],
  },
});
