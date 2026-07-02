import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const devEventLogEnabled = command === 'serve' && env.VITE_DEV_EVENT_LOG !== 'false';

  return {
    base: './',
    define: {
      __DEV_EVENT_LOG__: JSON.stringify(devEventLogEnabled),
    },
    resolve: {
      alias: {
        buffer: 'buffer/',
      },
    },
    optimizeDeps: {
      include: ['buffer'],
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      strictPort: true,
    },
    build: {
      target: 'es2020',
      sourcemap: false,
      cssCodeSplit: true,
      chunkSizeWarningLimit: 350,
      rollupOptions: {
        output: {
          manualChunks(id) {
            const normalizedId = id.replace(/\\/g, '/');
            if (normalizedId.includes('/node_modules/viem/')) return 'evm-viem';
            if (normalizedId.includes('/src/ecosystems/evm/runtime/')) return 'evm-runtime';
          },
        },
      },
    },
  };
});
