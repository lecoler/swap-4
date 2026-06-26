import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const devEventLogEnabled = command === 'serve' && env.VITE_DEV_EVENT_LOG !== 'false';

  return {
    base: './',
    define: {
      __DEV_EVENT_LOG__: JSON.stringify(devEventLogEnabled),
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      strictPort: true,
      proxy: {
        '/musk-api': {
          target: 'https://app.muskcloud.club',
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/musk-api/, ''),
        },
      },
    },
    build: {
      target: 'es2020',
      sourcemap: false,
      cssCodeSplit: true,
      chunkSizeWarningLimit: 350,
    },
  };
});
