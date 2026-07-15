import { defineConfig } from 'vitest/config';

export default defineConfig({
  define: {
    __DEV_EVENT_LOG__: 'true',
  },
  test: {
    environment: 'jsdom',
    globals: true,
    include: ['tests/unit/**/*.test.ts', 'tests/unit/**/*.test.tsx', 'tests/unit/**/*.test.mjs'],
    setupFiles: ['tests/setup.ts'],
  },
});
