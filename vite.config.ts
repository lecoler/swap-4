import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { defineConfig, loadEnv } from 'vite';
import type { Plugin, ProxyOptions } from 'vite';
import { createCompactLocalesPlugin } from './scripts/build/compact-locales';
import { LIMIT_ORDER_ORIGIN } from './src/ecosystems/evm/domains/limit-orders/api-endpoint';

type EvmChunkStrategy = 'auto' | 'codec-client' | 'unified';

const INTERNAL_RPC_CONFIG_PATH = resolve(
  process.cwd(),
  'src/ecosystems/evm/config/rpc-nodes.internal.local.json',
);
const INTERNAL_RPC_CLIENT_MODULE_PATH = resolve(
  process.cwd(),
  'src/ecosystems/evm/config/internal-rpc-node-data.ts',
).replace(/\\/g, '/');
const EMPTY_INTERNAL_RPC_CONFIG = { schemaVersion: 2, revision: 0, chains: {} } as const;
const STATIC_DATA_FIXTURE_ROOT = resolve(process.cwd(), 'tests/fixtures/static-data');
const FLEX_GAP_FALLBACK_SOURCE_PATH = resolve(process.cwd(), 'src/styles/flex-gap-fallback.css');
const FLEX_GAP_FALLBACK_URL_PLACEHOLDER = '__MUSKSWAP_FLEX_GAP_FALLBACK_URL__';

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

function createFlexGapFallbackAssetPlugin(source: string, command: 'build' | 'serve'): Plugin {
  const contentHash = createHash('sha256').update(source).digest('hex').slice(0, 12);
  const outputFileName = `assets/flex-gap-fallback-${contentHash}.css`;
  const href = command === 'build' ? `/${outputFileName}` : '/src/styles/flex-gap-fallback.css?direct';

  return {
    name: 'w-flex-gap-fallback-asset',
    enforce: 'pre',
    buildStart() {
      if (command !== 'build') return;
      this.emitFile({
        type: 'asset',
        fileName: outputFileName,
        source,
      });
    },
    transformIndexHtml(html) {
      if (!html.includes(FLEX_GAP_FALLBACK_URL_PLACEHOLDER)) {
        throw new Error('Flex-gap fallback URL placeholder is missing from index.html.');
      }
      return html.replace(FLEX_GAP_FALLBACK_URL_PLACEHOLDER, href);
    },
  };
}

function staticDataFixtureContentType(filePath: string): string | undefined {
  const extension = extname(filePath).toLowerCase();
  return {
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml; charset=utf-8',
  }[extension];
}

function createStaticDataFixturePlugin(): Plugin {
  return {
    name: 'w-static-data-fixtures',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(async (request, response, next) => {
        const requestUrl = request.url;
        if (!requestUrl) return next();
        let pathname: string;
        try {
          pathname = decodeURIComponent(new URL(requestUrl, 'http://localhost').pathname);
        } catch {
          response.statusCode = 400;
          response.end('Invalid fixture path');
          return;
        }
        if (pathname !== '/testResources' && !pathname.startsWith('/testResources/')) return next();
        if (request.method !== 'GET' && request.method !== 'HEAD') {
          response.statusCode = 405;
          response.end('Method not allowed');
          return;
        }
        const relativePath = pathname.slice('/testResources'.length).replace(/^\/+/, '');
        if (!relativePath || relativePath.includes('\\') || relativePath.split('/').includes('..')) {
          response.statusCode = 404;
          response.end('Fixture not found');
          return;
        }
        const filePath = resolve(STATIC_DATA_FIXTURE_ROOT, relativePath);
        if (!filePath.startsWith(`${STATIC_DATA_FIXTURE_ROOT}${sep}`)) {
          response.statusCode = 404;
          response.end('Fixture not found');
          return;
        }
        const contentType = staticDataFixtureContentType(filePath);
        if (!contentType) {
          response.statusCode = 404;
          response.end('Fixture not found');
          return;
        }
        try {
          const fileBody = await readFile(filePath);
          const body = extname(filePath).toLowerCase() === '.json'
            ? Buffer.from(fileBody.toString('utf8').replace(/\r\n/g, '\n'), 'utf8')
            : fileBody;
          response.statusCode = 200;
          response.setHeader('Content-Type', contentType);
          response.setHeader('Cache-Control', 'no-store');
          response.setHeader('Content-Length', body.byteLength);
          response.end(request.method === 'HEAD' ? undefined : body);
        } catch (error) {
          if (!isNodeError(error) || error.code !== 'ENOENT') return next(error);
          response.statusCode = 404;
          response.end('Fixture not found');
        }
      });
    },
  };
}

function resolveEvmChunkStrategy(value: string | undefined): EvmChunkStrategy {
  if (!value || value === 'unified') return 'unified';
  if (value === 'auto' || value === 'codec-client') return value;
  throw new Error(`Unsupported W_EVM_CHUNK_STRATEGY: ${value}`);
}

export default defineConfig(async ({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const evmChunkStrategy = resolveEvmChunkStrategy(env.W_EVM_CHUNK_STRATEGY);
  const devEventLogEnabled = command === 'serve' && env.VITE_DEV_EVENT_LOG !== 'false';
  const internalRpcConfig = await loadInternalRpcConfig(command);
  const flexGapFallbackSource = await readFile(FLEX_GAP_FALLBACK_SOURCE_PATH, 'utf8');
  const developmentStaticDataBaseUrl = command === 'serve'
    ? env.VITE_STATIC_DATA_BASE_URL
    : '';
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
  const announcementFeatureModules = [
    '/src/shared/announcements/announcement-feature.ts',
    '/src/shared/announcements/use-announcement-controller.ts',
    '/src/shared/announcements/AnnouncementDialog.tsx',
    '/src/shared/announcements/announcement.css',
    '/src/shared/announcements/announcement-controller-runtime.ts',
    '/src/shared/announcements/announcement-read-state.ts',
    '/src/shared/static-data/announcement-runtime.ts',
    '/src/shared/static-data/announcement-resource.ts',
    '/src/shared/static-data/announcement-schema.ts',
  ];
  const rpcStartupFeatureModules = [
    '/src/ecosystems/evm/runtime/rpc-selection-runtime.ts',
    '/src/ecosystems/evm/domains/rpc/rpc-config.ts',
    '/src/ecosystems/evm/domains/rpc/rpc-health-store.ts',
    '/src/ecosystems/evm/domains/rpc/rpc-selector.ts',
  ];
  const productionSwapRuntimeHelperModules = [
    '/src/shared/debug/dev-event-log.ts',
    '/src/ecosystems/evm/domains/quotes/quote-timing.ts',
    // Pure quote/state helpers are shared by the form and deferred runtimes.
    // Keep them in their existing helper chunk, without adding a request or cycle.
    '/src/ecosystems/evm/domains/quotes/quote-estimate.ts',
    '/src/ecosystems/evm/domains/quotes/dynamic-slippage.ts',
    '/src/ecosystems/evm/domains/quotes/slippage-policy.ts',
    '/src/ecosystems/evm/domains/trading/tax-evidence.ts',
    '/src/ecosystems/evm/features/swap/quote/quote-display.ts',
    '/src/ecosystems/evm/features/swap/quote/quote-mapping.ts',
    '/src/ecosystems/evm/features/swap/page/swap-async-context.ts',
    '/src/ecosystems/evm/features/swap/page/swap-submit-context.ts',
    '/src/ecosystems/evm/features/swap/tx/swap-action-model.ts',
    '/src/ecosystems/evm/features/swap/tx/swap-submit-attempt.ts',
    '/src/ecosystems/evm/features/swap/page/swap-internal-mode-state.ts',
    '/src/ecosystems/evm/features/swap/page/swap-quote-status-helpers.ts',
  ];
  // These views are already required together by both swap cores. Keep optional
  // dialogs, SDKs and RPC work out of this explicit group.
  const swapCoreViewModules = [
    '/src/shared/components/Button.tsx',
    '/src/shared/components/ErrorBanner.tsx',
    '/src/shared/components/LazyContentFallback.tsx',
    // Amount display formatting is used with these fields on both ecosystems.
    '/src/shared/format/number.ts',
    '/src/shared/components/TokenSelectButtonView.tsx',
    '/src/shared/components/TokenAvatarView.tsx',
    '/src/shared/components/SettingsIcon.tsx',
    '/src/shared/components/swap/TokenBalanceView.tsx',
    '/src/shared/components/swap/RiskIndicatorView.tsx',
    '/src/shared/components/swap/TokenAmountField.tsx',
    '/src/shared/assets/asset-manifest.ts',
  ];
  // These accessors share the same address table. Keep them together without
  // pulling official market-detail ABIs or clients into the chunk.
  const internalContractModules = [
    'internal-pool-contracts', 'fourmeme-contracts', 'openfour-contracts',
    'flap-contracts', 'cheese-contracts',
  ].map((name) => `/src/ecosystems/evm/domains/quotes/internal/${name}.ts`);
  const evmChainProfileDirectories = [
    ['/config/profiles/bsc/', 'evm-profile-bsc'],
    ['/config/profiles/base/', 'evm-profile-base'],
    ['/config/profiles/ethereum/', 'evm-profile-ethereum'],
    ['/config/profiles/arbitrum/', 'evm-profile-arbitrum'],
    ['/config/profiles/pgp/', 'evm-profile-pgp'],
    ['/config/profiles/xlayer/', 'evm-profile-xlayer'],
    ['/config/profiles/robinhood/', 'evm-profile-robinhood'],
  ] as const;

  return {
    base: '/',
    plugins: [
      createCompactLocalesPlugin(),
      createFlexGapFallbackAssetPlugin(flexGapFallbackSource, command),
      createInternalRpcConfigPlugin(internalRpcConfig),
      createStaticDataFixturePlugin(),
    ],
    define: {
      __DEV_EVENT_LOG__: JSON.stringify(devEventLogEnabled),
      __BSC_LIMIT_ORDER_MIN_USD__: command === 'serve' && mode === 'development' ? 1 : 20,
      'import.meta.env.VITE_STATIC_DATA_BASE_URL': JSON.stringify(developmentStaticDataBaseUrl ?? ''),
    },
    resolve: {
      alias: {
        buffer: 'buffer/',
      },
    },
    // Vite 开发服务器默认按 esnext 提供源码；旧 WebView 会在业务模块中的 `??=` 处解析失败。
    // 与生产构建保持同一语法基线，便于直接用局域网开发地址进行旧设备联调。
    esbuild: {
      target: 'es2020',
    },
    optimizeDeps: {
      include: ['buffer'],
      esbuildOptions: {
        target: 'es2020',
      },
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      strictPort: true,
      proxy: {
        '/api/v1/': {
          target: LIMIT_ORDER_ORIGIN,
          changeOrigin: true,
          configure(proxy) {
            proxy.on('proxyReq', (upstream, req) => {
              if (req.headers.origin === 'http://' + req.headers.host) {
                upstream.removeHeader('Origin');
              }
            });
          },
        } satisfies ProxyOptions,
      },
    },
    build: {
      target: 'es2020',
      minify: 'terser' as const,
      terserOptions: { ecma: 2020 as const, compress: { passes: 2 } },
      sourcemap: false,
      cssCodeSplit: true,
      chunkSizeWarningLimit: 350,
      rollupOptions: {
        output: {
          onlyExplicitManualChunks: true,
          manualChunks(id: string) {
            const normalizedId = id.replace(/\\/g, '/');
            // Core rendering and hooks are required together by every shell.
            // Leave compat/portal code on its existing optional loading path.
            if (normalizedId.endsWith('/src/shared/brand.ts')
              || /\/node_modules\/preact\/(?:dist|hooks\/dist|jsx-runtime\/dist)\//.test(normalizedId)) return 'ui-runtime';
            if (swapCoreViewModules.some((modulePath) => normalizedId.endsWith(modulePath))) return 'trade-core-views';
            if (internalContractModules.some((modulePath) => normalizedId.endsWith(modulePath))) return 'bsc-internal-contracts';
            // Unified is the BSC swap profile. Ship its constants with the
            // already preloaded BSC profiles instead of a second download hop.
            if (normalizedId.endsWith('/src/ecosystems/evm/domains/unified/chains/bsc/profile.ts')) return 'evm-profile-bsc';
            if (!devEventLogEnabled
              && productionSwapRuntimeHelperModules.some((modulePath) => normalizedId.includes(modulePath))) {
              return 'swap-runtime-helpers';
            }
            if (rpcStartupFeatureModules.some((modulePath) => normalizedId.includes(modulePath))) return 'rpc-startup-runtime';
            if (announcementFeatureModules.some((modulePath) => normalizedId.includes(modulePath))) return 'announcement-feature';
            if (bannerFeatureModules.some((modulePath) => normalizedId.includes(modulePath))) return 'banner-feature';
            const chainProfileChunk = evmChainProfileDirectories.find(([directory]) => (
              normalizedId.includes(directory)
            ));
            if (chainProfileChunk) return chainProfileChunk[1];
            if (evmCryptoVendorModules.some((modulePath) => normalizedId.includes(modulePath))) return 'evm-crypto';
            if (evmChunkStrategy === 'unified'
              && evmViemVendorModules.some((modulePath) => normalizedId.includes(modulePath))) {
              return 'evm-viem';
            }
            if (evmChunkStrategy === 'codec-client' && normalizedId.includes('/node_modules/viem/')) {
              return normalizedId.includes('/viem/_esm/actions/')
                  || normalizedId.includes('/viem/_esm/clients/')
                  || normalizedId.includes('/viem/_esm/utils/rpc')
                ? 'evm-viem-client'
                : 'evm-viem-codec';
            }
            if (evmChunkStrategy === 'codec-client'
              && evmViemVendorModules.some((modulePath) => normalizedId.includes(modulePath))) {
              return 'evm-viem-codec';
            }
            if (normalizedId.includes('/src/ecosystems/evm/runtime/')) return 'evm-runtime';
          },
        },
      },
    },
  };
});
