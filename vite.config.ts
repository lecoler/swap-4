import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const devEventLogEnabled = command === 'serve' && env.VITE_DEV_EVENT_LOG !== 'false';
  const evmCryptoVendorModules = ['/node_modules/@noble/', '/node_modules/@scure/'];
  const evmViemVendorModules = [
    '/node_modules/viem/',
    '/node_modules/abitype/',
    '/node_modules/ox/',
    '/node_modules/isows/',
    '/node_modules/ws/',
  ];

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
          onlyExplicitManualChunks: true,
          manualChunks(id) {
            const normalizedId = id.replace(/\\/g, '/');
            if (evmCryptoVendorModules.some((modulePath) => normalizedId.includes(modulePath))) return 'evm-crypto';
            if (evmViemVendorModules.some((modulePath) => normalizedId.includes(modulePath))) return 'evm-viem';
            if (normalizedId.includes('/src/ecosystems/evm/runtime/')) return 'evm-runtime';
          },
        },
      },
    },
  };
});
