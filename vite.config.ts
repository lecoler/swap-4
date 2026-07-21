import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { defineConfig, loadEnv } from 'vite';
import type { Plugin } from 'vite';

const INTERNAL_RPC_CONFIG_PATH = resolve(
  process.cwd(),
  'src/ecosystems/evm/config/rpc-nodes.internal.local.json',
);
const INTERNAL_RPC_CLIENT_MODULE_PATH = resolve(
  process.cwd(),
  'src/ecosystems/evm/config/internal-rpc-node-data.ts',
).replace(/\\/g, '/');
const EMPTY_INTERNAL_RPC_CONFIG = { schemaVersion: 2, revision: 0, chains: {} } as const;

function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && 'code' in error;
}

function validateInternalRpcConfigRoot(value: unknown): unknown {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('Internal RPC config root must be an object.');
  }
  const record = value as Record<string, unknown>;
  if (record.schemaVersion !== 2 || !Number.isInteger(record.revision) || Number(record.revision) < 1) {
    throw new Error('Internal RPC config schemaVersion/revision is invalid.');
  }
  if (typeof record.chains !== 'object' || record.chains === null || Array.isArray(record.chains)) {
    throw new Error('Internal RPC config chains must be an object.');
  }
  return value;
}

async function loadInternalRpcConfig(command: 'build' | 'serve'): Promise<unknown> {
  if (command !== 'serve') return EMPTY_INTERNAL_RPC_CONFIG;
  try {
    const content = await readFile(INTERNAL_RPC_CONFIG_PATH, 'utf8');
    return validateInternalRpcConfigRoot(JSON.parse(content) as unknown);
  } catch (error) {
    if (isNodeError(error) && error.code === 'ENOENT') return EMPTY_INTERNAL_RPC_CONFIG;
    throw error;
  }
}

function createInternalRpcConfigPlugin(data: unknown): Plugin {
  return {
    name: 'w-internal-rpc-config',
    apply: 'serve',
    transform(_code, id) {
      const normalizedId = id.split('?', 1)[0]?.replace(/\\/g, '/');
      return normalizedId === INTERNAL_RPC_CLIENT_MODULE_PATH
        ? `export default ${JSON.stringify(data)};`
        : null;
    },
  };
}

export default defineConfig(async ({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const devEventLogEnabled = command === 'serve' && env.VITE_DEV_EVENT_LOG !== 'false';
  const internalRpcConfig = await loadInternalRpcConfig(command);
  const evmCryptoVendorModules = ['/node_modules/@noble/', '/node_modules/@scure/'];
  const evmViemVendorModules = [
    '/node_modules/viem/',
    '/node_modules/abitype/',
    '/node_modules/ox/',
    '/node_modules/isows/',
    '/node_modules/ws/',
  ];
  const bannerFeatureModules = [
    '/src/shared/components/swap/banner-feature.ts',
    '/src/shared/components/swap/SwapBanner.tsx',
    '/src/shared/static-data/banner-runtime.ts',
  ];
  const rpcStartupFeatureModules = [
    '/src/ecosystems/evm/runtime/rpc-selection-runtime.ts',
    '/src/ecosystems/evm/domains/rpc/rpc-config.ts',
    '/src/ecosystems/evm/domains/rpc/rpc-health-store.ts',
    '/src/ecosystems/evm/domains/rpc/rpc-selector.ts',
  ];

  return {
    base: '/',
    plugins: [createInternalRpcConfigPlugin(internalRpcConfig)],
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
          manualChunks(id: string) {
            const normalizedId = id.replace(/\\/g, '/');
            if (rpcStartupFeatureModules.some((modulePath) => normalizedId.includes(modulePath))) return 'rpc-startup-runtime';
            if (bannerFeatureModules.some((modulePath) => normalizedId.includes(modulePath))) return 'banner-feature';
            if (evmCryptoVendorModules.some((modulePath) => normalizedId.includes(modulePath))) return 'evm-crypto';
            if (evmViemVendorModules.some((modulePath) => normalizedId.includes(modulePath))) return 'evm-viem';
            if (normalizedId.includes('/src/ecosystems/evm/runtime/')) return 'evm-runtime';
          },
        },
      },
    },
  };
});
