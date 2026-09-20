import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { gzipSync } from 'node:zlib';
import { htmlModuleEntries } from './performance/html-module-entries.mjs';

const STRICT = process.argv.includes('--strict');
const HTML_ENTRY = path.resolve(process.cwd(), 'dist', 'index.html');
const ASSETS_DIR = path.resolve(process.cwd(), 'dist', 'assets');
const APP_SOURCE_DIR = path.resolve(process.cwd(), 'src', 'app');
const SOLANA_SOURCE_DIR = path.resolve(process.cwd(), 'src', 'ecosystems', 'solana');
const SOLANA_COMMON_TOKEN_ASSET_PATHS = ['sol.webp', 'usdt.png', 'usdc.webp'].map((fileName) =>
  path.resolve(process.cwd(), 'public', 'assets', 'shared', fileName),
);
const SHARED_RUNTIME_DIRS = [
  path.resolve(process.cwd(), 'src', 'shared', 'components'),
  path.resolve(process.cwd(), 'src', 'shared', 'tx'),
  path.resolve(process.cwd(), 'src', 'shared', 'market'),
];

const FORBIDDEN_SYMBOLS = [
  'https://bsc-dataseed.binance.org',
  'bsc-dataseed',
  'open-platform.nodereal.io',
  'base-rpc.publicnode.com',
  'mainnet.base.org',
  'flashy-skilled-meadow.ethereum-mainnet.quiknode.pro',
  'ethereum-rpc.publicnode.com',
  'eth.drpc.org',
  'eth-mainnet.g.alchemy.com',
  'arbitrum-one-rpc.publicnode.com',
  'arb1.arbitrum.io',
  'arbitrum.drpc.org',
  'pgpnode.pgachain.org',
  'api.elastos.io/pg',
  'newpgp.battlechicken.cn',
  'rpc.ankr.com/xlayer',
  'rpc.xlayer.tech',
  'xlayerrpc.okx.com',
  'rpc.mainnet.chain.robinhood.com',
  'practical-rough-shard.robinhood-mainnet.quiknode.pro',
  'createPublicClient',
  'createWalletClient',
  'simulateTokenTaxes',
  'TaxSimulationResult',
  'RouteFi Onchain CA',
  'QUOTE_ENGINE_ABI',
  'HANDLER_TAX_ABI',
  '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c',
  '0x55d398326f99059ff775485246999027b3197955',
  '0x2c4d3753396133b928115d3f77e5e616bcb93eaa',
  '0x7dff5d775c1caf95797f465fc09e1982f87a59e9',
  '0x9120704ec1bb8c4a003a6c4ff2f5121a185a62cc',
  '0xcdc4ed21b5c3e9e9524c886501fa323ea1726ed6',
  '0xfe9a402b9684f0b1899ccc47c9a064b2d09cefd1',
  '0xf497cd44341eceb9127d5b63cf0823e34a7724f0',
  '0x351d9bd045917cf41dc9bebb14fdb0ce9b76e4c3',
  '0x4200000000000000000000000000000000000006',
  '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913',
  '0x60a3e35cc302bfa44cb288bc5a4f316fdb1adb42',
  '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2',
  '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
  '0xdac17f958d2ee523a2206206994597c13d831ec7',
  '0x6b175474e89094c44da98b954eedeac495271d0f',
  '0x8d0e9b200739d102eddfcba77cb1d702ed8d1032',
  '0xe017950655792c18da965de44394bb19eda3d309',
  '0xa0307f12d66f114465ffae0de33041e22587812b',
  '0xb36f785dbe03ecfbe9c23f5111c9dbe96930de09',
  '0x4ff8077c12daf666555c5f7d0a2f2bbc13f88a36',
  '0x82af49447d8a07e3bd95bd0d56f35241523fbab1',
  '0xaf88d065e77c8cc2239327c5edb3a432268e5831',
  '0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9',
  '0xda10009cbd5d07dd0cecc66161fc93d7c9000da1',
  '0xf8e8bbb159d552af62a1085ae18f90d70f7c8d17',
  '0x1369a5f999618607bb0bb92892ef69e2233f88f8',
  '0x800e5c441b84a3e809e2ec922beee9f32f954b11',
  '0xf9bf836fed97a9c9bfe4d4c28316b9400c59cc6b',
  '0x432a4ba28d7330317423a7f6f908557b6cffdf1b',
  '0xa08a53d67ad7e5ede12ee0de8c583d567df4779e',
  '0x3f67bdfb5003723e70bf18c7f6239814a2437ba8',
  '0x0f7a4ebda3e4b70493bc7b10e77299e4a0ef8681',
  '0xefeeec38b53895d8228e2d63ae6e467c0ad6cd629',
  '0x0f0c7369887fb5d87f097803ebd9f73c34239e3a',
  '0x6dc683ec0259f58e0a7f66d3c97aa01bc5511bf1',
  '0xe538905cf8410324e03a5a23c1c177a474d59b2b',
  '0x74b7f16337b8972027f6196a17a631ac6de26d22',
  '0x1e4a5963abfd975d8c9021ce480b42188849d41d',
  '0x779ded0c9e1022225f8e0630b35a9b54be713736',
  '0x5a77f1443d16ee5761d310e38b62f77f726bc71c',
  '0xbbfd4a75e1248618aa80005c901dba91c02f4354',
  '0xadf8b491d43e0fce4596927427c51d263d4b61cb',
  '0x9e097dce445da9f267993789252df48cfbffadc6',
  '0x4b2ab38dbf28d31d467aa8993f6c2585981d6804',
  '0x4f0c28f5926afda16bf2506d5d9e57ea190f9bca',
  '0xd1b797d92d87b688193a2b976efc8d577d204343',
  '0x315e413a11ab0df498ef83873012430ca36638ae',
  '0xdf38f24fe153761634be942f9d859f3dba857e95',
  '0x182a927119d56008d921126764bf884221b10f59',
  '0x630db8e822805c82ca40a54dae02dd5ac31f7fcf',
  '0x2ccadb1e437aa9cdcc741574bda154686b1f04c09',
  '0x7ccc1e278aca552a1280af2fd44920c645caad35',
  '0x717ab5de152bcb2f42ba10a6a087373db1a79f84',
  '0x8c3ceabebc63294704eca5e6db025c7495a3fac1',
  '0xf1cbfb1b12408dedba6dcd7bb57730baef6584fb',
  '0x5b378bf43f63d6bd1623d28d984549240eb7422e',
  '0x0bd7d308f8e1639fab988df18a8011f41eacad73',
  '0x5fc5360d0400a0fd4f2af552add042d716f1d168',
  '0xb283e38bd52551e9875ecfa29c6dfba9c2e9a433',
  '0x3a8f6d20505b8e6fa57b30270ebd6dbd0764e46f',
  '0x8bceaa40b9acdfaedf85adf4ff01f5ad6517937f',
  '0x89e5db8b5aa49aa85ac63f691524311aeb649eba',
  '0x1f7d7550b1b028f7571e69a784071f0205fd2efa',
  '0x73991a25c818bf1f1128deaab1492d45638de0d3',
  'tryBuy',
  'trySell',
  'estimateBuyByBudget',
  'estimateSell',
  'w:tx-history',
  'tradeHistoryKey',
  'MAX_HISTORY_RECORDS',
  'runPostTxAggregateRefresh',
  '@solana/web3.js',
  '@solana/spl-token',
  'node.muskcloud.club/sol',
  'solQuote',
  'solSwap',
  'getSolanaToken',
  'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb',
  'networks/solana',
  'VITE_STATIC_DATA_BASE_URL',
  '/manifest.json',
  'w.staticData.',
  'banner-images',
  '/data/token-list/',
  '/data/announcements/',
  'w.staticData.announcements',
];

const DIAGNOSTIC_SYMBOLS = [
  'quoteBestExactInput',
  'swapBestExactInput',
  'swapExactInputWithRoute',
];

const FORBIDDEN_FIRST_SCREEN_RESOURCES = [
  'EvmShell',
  'SwapPage',
  'evm-viem',
  'evm-runtime',
  'SolanaShellEntry',
  'SolanaShell',
  '@solana/web3.js',
  '@solana/spl-token',
  'node.muskcloud.club/sol',
  'banner-runtime',
  'banner-feature',
  'token-ranking-feature',
  '/testResources/manifest.json',
  'announcement-feature',
];
const REQUIRED_GROUPED_RUNTIME_CHUNKS = [
  /^trade-core-views-.*\.js$/,
  /^banner-feature-.*\.js$/,
  /^token-ranking-feature-.*\.js$/,
  /^rpc-startup-runtime-.*\.js$/,
  /^announcement-feature-.*\.js$/,
  /^evm-profile-bsc-.*\.js$/,
  /^evm-profile-base-.*\.js$/,
  /^evm-profile-ethereum-.*\.js$/,
  /^evm-profile-arbitrum-.*\.js$/,
  /^evm-profile-pgp-.*\.js$/,
  /^evm-profile-xlayer-.*\.js$/,
  /^evm-profile-robinhood-.*\.js$/,
];
const FORBIDDEN_FRAGMENTED_RUNTIME_CHUNKS = [
  /^SwapBanner-.*\.js$/,
  /^banner-runtime-.*\.js$/,
  /^TokenRankingPanel-.*\.js$/,
  /^token-ranking-runtime-.*\.js$/,
  /^rpc-selector-.*\.js$/,
  /^AnnouncementDialog-.*\.js$/,
  /^announcement-controller-runtime-.*\.js$/,
  /^announcement-read-state-.*\.js$/,
  /^announcement-runtime-.*\.js$/,
  /^announcement-resource-.*\.js$/,
  /^announcement-schema-.*\.js$/,
  /^locale-module-loaders-.*\.js$/,
];
// Handler tax/Exact Output identity、账户保护以及 BSC 内盘聚合买入只保留轻量 intent、
// quote-key 与本地保护重投影接线；Profile、ABI、RPC、Route cache 和提交实现仍全部动态加载。
// URL 币对恢复与历史监听属于首屏状态处理，额外保留 256 B gzip 预算。
const EVM_SWAP_CORE_MAX_GZIP_BYTES = 25 * 1024 + 256;
const LIQUIDITY_PAGE_MAX_GZIP_BYTES = 15 * 1024;
const EVM_VIEM_CRYPTO_MAX_GZIP_BYTES = 75 * 1024;
const FORBIDDEN_EVM_SWAP_STATIC_RESOURCES = [
  'evm-viem',
  'read-multicall',
  'public-read-client',
  'aggregate-read-plan',
  'InternalModeInitEffectHost',
  'announcement-feature',
];
const FORBIDDEN_SUCCESS_QUOTE_ERROR_CHUNKS = [
  /^errors-.*\.js$/,
  /^bsc-internal-aggregator-errors-.*\.js$/,
];
const SOLANA_SHELL_MAX_GZIP_BYTES = 18 * 1024;
// 稳定代币弹层壳、语义状态、共享滚动锁、金额输入同步清洗及后置 IndexedDB 缓存 chunk
// 的分发元数据、共用的字符与代币精度校验、分享链接恢复与 URL 同步均属首屏必要逻辑；
// 仍禁止 Selector 业务内容、SDK 或其他业务 runtime 回流。
const SOLANA_STATIC_CLOSURE_MAX_GZIP_BYTES = 40_448;
const SOLANA_COMMON_TOKEN_ASSETS_MAX_BYTES = 24 * 1024;
const INITIAL_CSS_MAX_GZIP_BYTES = 11.5 * 1024;
const FORBIDDEN_SOLANA_SHELL_STATIC_RESOURCES = [
  'SolanaShellEntry',
  'index.browser.esm',
  'evm-crypto',
  'balances',
  'price-',
  'wallet-transaction',
  'wrap-',
  'swap-',
  'global-refresh-scheduler',
  'announcement-feature',
];
const FORBIDDEN_ANNOUNCEMENT_STATIC_RESOURCES = [
  'announcement-feature',
  'AnnouncementDialog',
  'announcement-controller-runtime',
  'announcement-read-state',
  'announcement-runtime',
  'announcement-resource',
  'announcement-schema',
];

function newestAppChunk(files) {
  const appChunks = files
    .filter((file) => /^App-.*\.js$/.test(file.name))
    .sort((left, right) => right.mtimeMs - left.mtimeMs);
  return appChunks[0];
}

function newestSwapPageChunk(files) {
  return files
    .filter((file) => /^SwapPage-.*\.js$/.test(file.name))
    .sort((left, right) => right.mtimeMs - left.mtimeMs)[0];
}

function newestLiquidityPageChunk(files) {
  return files
    .filter((file) => /^LiquidityPage-.*\.js$/.test(file.name))
    .sort((left, right) => right.mtimeMs - left.mtimeMs)[0];
}

function newestSwapRefreshRuntimeChunk(files) {
  return files
    .filter((file) => /^swap-refresh-runtime-.*\.js$/.test(file.name))
    .sort((left, right) => right.mtimeMs - left.mtimeMs)[0];
}

function newestSolanaShellChunk(files) {
  return files
    .filter((file) => /^SolanaShell-.*\.js$/.test(file.name))
    .sort((left, right) => right.mtimeMs - left.mtimeMs)[0];
}

function newestEvmShellChunk(files) {
  return files
    .filter((file) => /^EvmShell-.*\.js$/.test(file.name))
    .sort((left, right) => right.mtimeMs - left.mtimeMs)[0];
}

function newestInitialCssAsset(files) {
  return files
    .filter((file) => /^index-.*\.css$/.test(file.name))
    .sort((left, right) => right.mtimeMs - left.mtimeMs)[0];
}

function staticModuleImports(source) {
  const importPattern = /\bimport\s*(?!\()(?:(?:[\w$*{},\s]+?from\s*)?)(['"])([^'"]+)\1/g;
  return [...source.matchAll(importPattern)].map((match) => match[2]);
}

async function collectStaticChunkClosure(rootChunk, files) {
  if (!rootChunk) return [];
  const availableChunks = new Set(files.map((file) => file.name));
  const queue = [rootChunk.name];
  const closure = [];
  const seen = new Set();
  while (queue.length) {
    const chunkName = queue.shift();
    if (!chunkName || seen.has(chunkName)) continue;
    seen.add(chunkName);
    closure.push(chunkName);
    const source = await readFile(path.join(ASSETS_DIR, chunkName), 'utf8');
    for (const specifier of staticModuleImports(source)) {
      const importedChunk = path.basename(specifier);
      if (availableChunks.has(importedChunk)) queue.push(importedChunk);
    }
  }
  return closure;
}

async function walkSourceFiles(dir, out = []) {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await walkSourceFiles(fullPath, out);
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      out.push(fullPath);
    }
  }
  return out;
}

async function findStaticEcosystemSourceImports() {
  const violations = [];
  const staticImportPattern =
    /\b(?:import|export)\s+(?!\()(?:(?:type\s+)?[\s\S]*?\s+from\s+)?['"][^'"]*ecosystems\/(?:evm|solana)[^'"]*['"]/g;
  for (const file of await walkSourceFiles(APP_SOURCE_DIR)) {
    const source = await readFile(file, 'utf8');
    for (const match of source.matchAll(staticImportPattern)) {
      violations.push(`${path.relative(process.cwd(), file)}: ${match[0].replace(/\s+/g, ' ')}`);
    }
  }
  return violations;
}

async function findForbiddenSourceImports(rootDir, forbiddenPattern, label) {
  const violations = [];
  const importPattern = /\b(?:import|export)\s+(?!\()(?:(?:type\s+)?[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/g;
  for (const file of await walkSourceFiles(rootDir)) {
    const source = await readFile(file, 'utf8');
    for (const match of source.matchAll(importPattern)) {
      const specifier = match[1];
      if (!forbiddenPattern.test(specifier.replace(/\\/g, '/'))) continue;
      violations.push(`${label}:${path.relative(process.cwd(), file)}: ${match[0].replace(/\s+/g, ' ')}`);
    }
  }
  return violations;
}

async function main() {
  let files;
  try {
    files = await readdir(ASSETS_DIR, { withFileTypes: true });
  } catch {
    console.error(`[first-screen-runtime] Missing ${ASSETS_DIR}. Run pnpm run build first.`);
    process.exit(1);
  }

  const chunk = newestAppChunk(files.filter((file) => file.isFile()));
  if (!chunk) {
    console.error('[first-screen-runtime] Missing App-*.js chunk. Run pnpm run build first.');
    process.exit(1);
  }

  const chunkPath = path.join(ASSETS_DIR, chunk.name);
  const assetFileNames = files.filter((file) => file.isFile()).map((file) => file.name);
  const missingGroupedRuntimeChunks = REQUIRED_GROUPED_RUNTIME_CHUNKS
    .filter((pattern) => !assetFileNames.some((fileName) => pattern.test(fileName)))
    .map((pattern) => pattern.source);
  const fragmentedRuntimeChunks = assetFileNames.filter((fileName) =>
    FORBIDDEN_FRAGMENTED_RUNTIME_CHUNKS.some((pattern) => pattern.test(fileName)),
  );
  const source = await readFile(chunkPath, 'utf8');
  const foundForbidden = FORBIDDEN_SYMBOLS.filter((symbol) => source.includes(symbol));
  const foundDiagnostic = DIAGNOSTIC_SYMBOLS.filter((symbol) => source.includes(symbol));
  const html = await readFile(HTML_ENTRY, 'utf8').catch(() => '');
  const relativeRootHtmlResources = [...html.matchAll(/\b(?:src|href)=["'](\.\/[^"']+)["']/g)]
    .map((match) => match[1]);
  const foundForbiddenHtmlResources = FORBIDDEN_FIRST_SCREEN_RESOURCES.filter((symbol) => html.includes(symbol));
  const entryNames = htmlModuleEntries(html).map((entry) => path.posix.basename(entry));
  if (!entryNames.length || entryNames.some((name) => !assetFileNames.includes(name))) {
    throw new Error('[first-screen-runtime] Missing module entry referenced by index.html.');
  }
  const entrySource = (await Promise.all(entryNames.map((name) => readFile(path.join(ASSETS_DIR, name), 'utf8')))).join('\n');
  const foundForbiddenEntryResources = FORBIDDEN_FIRST_SCREEN_RESOURCES.filter((symbol) => entrySource.includes(symbol));
  const swapPageChunk = newestSwapPageChunk(files.filter((file) => file.isFile()));
  const swapPageSource = swapPageChunk ? await readFile(path.join(ASSETS_DIR, swapPageChunk.name), 'utf8') : '';
  const swapPageGzipBytes = swapPageSource ? gzipSync(swapPageSource).byteLength : 0;
  const swapPageStaticImports = await collectStaticChunkClosure(swapPageChunk, files.filter((file) => file.isFile()));
  const foundForbiddenSwapStaticResources = FORBIDDEN_EVM_SWAP_STATIC_RESOURCES.filter((symbol) =>
    swapPageStaticImports.some((specifier) => specifier.includes(symbol)),
  );
  const swapRefreshRuntimeChunk = newestSwapRefreshRuntimeChunk(files.filter((file) => file.isFile()));
  const swapRefreshRuntimeStaticImports = await collectStaticChunkClosure(
    swapRefreshRuntimeChunk,
    files.filter((file) => file.isFile()),
  );
  const foundSuccessQuoteErrorChunks = swapRefreshRuntimeStaticImports.filter((fileName) =>
    FORBIDDEN_SUCCESS_QUOTE_ERROR_CHUNKS.some((pattern) => pattern.test(fileName)),
  );
  const liquidityPageChunk = newestLiquidityPageChunk(files.filter((file) => file.isFile()));
  const liquidityPageSource = liquidityPageChunk
    ? await readFile(path.join(ASSETS_DIR, liquidityPageChunk.name), 'utf8')
    : '';
  const liquidityPageGzipBytes = liquidityPageSource ? gzipSync(liquidityPageSource).byteLength : 0;
  const evmVendorChunkNames = assetFileNames.filter((fileName) => /^evm-(?:viem|crypto)-.*\.js$/.test(fileName));
  const evmViemCryptoGzipBytes = (
    await Promise.all(evmVendorChunkNames.map(async (fileName) => {
      const vendorSource = await readFile(path.join(ASSETS_DIR, fileName));
      return gzipSync(vendorSource).byteLength;
    }))
  ).reduce((total, size) => total + size, 0);
  const solanaShellChunk = newestSolanaShellChunk(files.filter((file) => file.isFile()));
  const solanaShellSource = solanaShellChunk ? await readFile(path.join(ASSETS_DIR, solanaShellChunk.name), 'utf8') : '';
  const solanaShellGzipBytes = solanaShellSource ? gzipSync(solanaShellSource).byteLength : 0;
  const solanaShellStaticImports = await collectStaticChunkClosure(solanaShellChunk, files.filter((file) => file.isFile()));
  const solanaStaticClosureGzipBytes = (
    await Promise.all(solanaShellStaticImports.map(async (chunkName) => {
      const chunkSource = await readFile(path.join(ASSETS_DIR, chunkName));
      return gzipSync(chunkSource).byteLength;
    }))
  ).reduce((total, size) => total + size, 0);
  const foundForbiddenSolanaStaticResources = FORBIDDEN_SOLANA_SHELL_STATIC_RESOURCES.filter((symbol) =>
    solanaShellStaticImports.some((specifier) => specifier.includes(symbol)),
  );
  const evmShellChunk = newestEvmShellChunk(files.filter((file) => file.isFile()));
  const evmShellStaticImports = await collectStaticChunkClosure(evmShellChunk, files.filter((file) => file.isFile()));
  const foundAnnouncementStaticLeaks = FORBIDDEN_ANNOUNCEMENT_STATIC_RESOURCES.filter((symbol) =>
    [...evmShellStaticImports, ...solanaShellStaticImports, ...swapPageStaticImports]
      .some((specifier) => specifier.includes(symbol)),
  );
  const initialCssAsset = newestInitialCssAsset(files.filter((file) => file.isFile()));
  const initialCssSource = initialCssAsset ? await readFile(path.join(ASSETS_DIR, initialCssAsset.name)) : undefined;
  const initialCssGzipBytes = initialCssSource ? gzipSync(initialCssSource).byteLength : 0;
  const announcementCssLeaked = initialCssSource?.includes('.announcement-timeline')
    || initialCssSource?.includes('.announcement-dialog');
  const solanaCommonTokenAssetsBytes = (
    await Promise.all(SOLANA_COMMON_TOKEN_ASSET_PATHS.map((assetPath) => readFile(assetPath)))
  ).reduce((total, asset) => total + asset.byteLength, 0);
  const staticEcosystemImports = await findStaticEcosystemSourceImports();
  const solanaImportsEvm = await findForbiddenSourceImports(SOLANA_SOURCE_DIR, /ecosystems\/evm/, 'solana-imports-evm');
  const sharedImportsEcosystem = (
    await Promise.all(SHARED_RUNTIME_DIRS.map((dir) => findForbiddenSourceImports(dir, /ecosystems\/(?:evm|solana)/, 'shared-imports-ecosystem')))
  ).flat();

  console.log(`[first-screen-runtime] Scanned ${path.relative(process.cwd(), chunkPath)}`);
  console.log(`[first-screen-runtime] Forbidden symbols: ${foundForbidden.length ? foundForbidden.join(', ') : 'none'}`);
  console.log(`[first-screen-runtime] Diagnostic symbols: ${foundDiagnostic.length ? foundDiagnostic.join(', ') : 'none'}`);
  console.log(
    `[first-screen-runtime] HTML forbidden resources: ${
      foundForbiddenHtmlResources.length ? foundForbiddenHtmlResources.join(', ') : 'none'
    }`,
  );
  console.log(
    `[first-screen-runtime] Announcement static leaks: ${
      foundAnnouncementStaticLeaks.length ? foundAnnouncementStaticLeaks.join(', ') : 'none'
    }, initial CSS=${announcementCssLeaked ? 'leaked' : 'clean'}`,
  );
  console.log(
    `[first-screen-runtime] Relative root HTML resources: ${
      relativeRootHtmlResources.length ? relativeRootHtmlResources.join(', ') : 'none'
    }`,
  );
  console.log(
    `[first-screen-runtime] Entry forbidden resources: ${
      foundForbiddenEntryResources.length ? foundForbiddenEntryResources.join(', ') : 'none'
    }`,
  );
  console.log(
    `[first-screen-runtime] EVM Swap core: ${swapPageChunk?.name ?? 'missing'}, gzip=${(
      swapPageGzipBytes / 1024
    ).toFixed(2)}KB, forbidden static resources=${
      foundForbiddenSwapStaticResources.length ? foundForbiddenSwapStaticResources.join(', ') : 'none'
    }`,
  );
  console.log(
    `[first-screen-runtime] Successful quote error chunks: ${
      foundSuccessQuoteErrorChunks.length ? foundSuccessQuoteErrorChunks.join(', ') : 'deferred'
    }`,
  );
  console.log(
    `[first-screen-runtime] EVM Liquidity page: ${liquidityPageChunk?.name ?? 'missing'}, gzip=${(
      liquidityPageGzipBytes / 1024
    ).toFixed(2)}KB`,
  );
  console.log(
    `[first-screen-runtime] EVM viem+crypto: gzip=${(evmViemCryptoGzipBytes / 1024).toFixed(2)}KB/${
      evmVendorChunkNames.length
    } chunks`,
  );
  console.log(
    `[first-screen-runtime] Solana Swap core: ${solanaShellChunk?.name ?? 'missing'}, gzip=${(
      solanaShellGzipBytes / 1024
    ).toFixed(2)}KB, static closure=${solanaStaticClosureGzipBytes}B/${(
      solanaStaticClosureGzipBytes / 1024
    ).toFixed(2)}KB, forbidden static resources=${
      foundForbiddenSolanaStaticResources.length ? foundForbiddenSolanaStaticResources.join(', ') : 'none'
    }`,
  );
  console.log(
    `[first-screen-runtime] Initial CSS: ${initialCssAsset?.name ?? 'missing'}, gzip=${(
      initialCssGzipBytes / 1024
    ).toFixed(2)}KB`,
  );
  console.log(`[first-screen-runtime] Solana common token assets: ${(solanaCommonTokenAssetsBytes / 1024).toFixed(2)}KB`);
  console.log(
    `[first-screen-runtime] App static ecosystem imports: ${
      staticEcosystemImports.length ? staticEcosystemImports.join(' | ') : 'none'
    }`,
  );
  console.log(`[first-screen-runtime] Solana imports EVM: ${solanaImportsEvm.length ? solanaImportsEvm.join(' | ') : 'none'}`);
  console.log(
    `[first-screen-runtime] Shared imports ecosystem: ${sharedImportsEcosystem.length ? sharedImportsEcosystem.join(' | ') : 'none'}`,
  );
  console.log(
    `[first-screen-runtime] Grouped post-core runtime chunks: missing=${
      missingGroupedRuntimeChunks.length ? missingGroupedRuntimeChunks.join(', ') : 'none'
    }, fragmented=${fragmentedRuntimeChunks.length ? fragmentedRuntimeChunks.join(', ') : 'none'}`,
  );

  if (STRICT && foundForbidden.length) {
    console.error('[first-screen-runtime] Runtime-only symbols leaked into App chunk.');
    process.exit(1);
  }
  if (STRICT && foundForbiddenHtmlResources.length) {
    console.error('[first-screen-runtime] Runtime chunks leaked into index.html preload.');
    process.exit(1);
  }
  if (STRICT && relativeRootHtmlResources.length) {
    console.error('[first-screen-runtime] Root deployment contains relative HTML resources.');
    process.exit(1);
  }
  if (STRICT && foundForbiddenEntryResources.length) {
    console.error('[first-screen-runtime] Runtime chunks leaked into entry chunk preload graph.');
    process.exit(1);
  }
  if (STRICT && !swapPageChunk) {
    console.error('[first-screen-runtime] Missing SwapPage-*.js chunk.');
    process.exit(1);
  }
  if (STRICT && swapPageGzipBytes > EVM_SWAP_CORE_MAX_GZIP_BYTES) {
    console.error('[first-screen-runtime] EVM Swap core exceeded the 25.25KiB gzip budget.');
    process.exit(1);
  }
  if (STRICT && foundForbiddenSwapStaticResources.length) {
    console.error('[first-screen-runtime] Heavy EVM read runtime leaked into SwapPage static imports.');
    process.exit(1);
  }
  if (STRICT && (!swapRefreshRuntimeChunk || foundSuccessQuoteErrorChunks.length)) {
    console.error('[first-screen-runtime] Quote error formatting leaked into the successful quote static closure.');
    process.exit(1);
  }
  if (STRICT && (!liquidityPageChunk || liquidityPageGzipBytes > LIQUIDITY_PAGE_MAX_GZIP_BYTES)) {
    console.error('[first-screen-runtime] EVM Liquidity page is missing or exceeded the 15KB gzip budget.');
    process.exit(1);
  }
  if (STRICT && (evmVendorChunkNames.length !== 2 || evmViemCryptoGzipBytes > EVM_VIEM_CRYPTO_MAX_GZIP_BYTES)) {
    console.error('[first-screen-runtime] EVM viem+crypto is missing, fragmented, or exceeded the 75KB gzip budget.');
    process.exit(1);
  }
  if (STRICT && !solanaShellChunk) {
    console.error('[first-screen-runtime] Missing SolanaShell-*.js chunk.');
    process.exit(1);
  }
  if (STRICT && solanaShellGzipBytes > SOLANA_SHELL_MAX_GZIP_BYTES) {
    console.error('[first-screen-runtime] Solana Swap core exceeded the 18KB gzip budget.');
    process.exit(1);
  }
  if (STRICT && foundForbiddenSolanaStaticResources.length) {
    console.error('[first-screen-runtime] Solana SDK or interaction runtime leaked into SolanaShell static imports.');
    process.exit(1);
  }
  if (STRICT && (foundAnnouncementStaticLeaks.length || announcementCssLeaked)) {
    console.error('[first-screen-runtime] Announcement runtime, dialog, or timeline CSS leaked into a first-screen static closure.');
    process.exit(1);
  }
  if (STRICT && solanaStaticClosureGzipBytes > SOLANA_STATIC_CLOSURE_MAX_GZIP_BYTES) {
    console.error('[first-screen-runtime] Solana static closure exceeded the 40,448B gzip budget.');
    process.exit(1);
  }
  if (STRICT && (!initialCssAsset || initialCssGzipBytes > INITIAL_CSS_MAX_GZIP_BYTES)) {
    console.error('[first-screen-runtime] Initial CSS is missing or exceeded the 11.5KB gzip budget.');
    process.exit(1);
  }
  if (STRICT && solanaCommonTokenAssetsBytes > SOLANA_COMMON_TOKEN_ASSETS_MAX_BYTES) {
    console.error('[first-screen-runtime] Solana common token assets exceeded the 24KB budget.');
    process.exit(1);
  }
  if (STRICT && staticEcosystemImports.length) {
    console.error('[first-screen-runtime] src/app contains static imports from an ecosystem runtime.');
    process.exit(1);
  }
  if (STRICT && solanaImportsEvm.length) {
    console.error('[first-screen-runtime] src/ecosystems/solana imports EVM runtime.');
    process.exit(1);
  }
  if (STRICT && sharedImportsEcosystem.length) {
    console.error('[first-screen-runtime] shared UI/tx/market imports an ecosystem runtime.');
    process.exit(1);
  }
  if (STRICT && (missingGroupedRuntimeChunks.length || fragmentedRuntimeChunks.length)) {
    console.error('[first-screen-runtime] Grouped post-core runtimes regressed into fragmented chunks.');
    process.exit(1);
  }
}

main().catch((error) => {
  console.error('[first-screen-runtime] Scan failed.');
  console.error(error);
  process.exit(1);
});
