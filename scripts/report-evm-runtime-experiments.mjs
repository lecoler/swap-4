import { gzipSync } from 'node:zlib';
import { build } from 'vite';

const strategies = ['unified', 'auto', 'codec-client'];
const featureModules = {
  swapCore: '/src/ecosystems/evm/features/swap/page/SwapPage.tsx',
  seedQuote: '/src/ecosystems/evm/features/swap/modes/swap-aggregator/quote-source.ts',
  balanceRead: '/src/ecosystems/evm/domains/wallet/balances.ts',
  allowance: '/src/ecosystems/evm/features/swap/page/allowance-preload-runtime.ts',
  transactionSubmit: '/src/ecosystems/evm/domains/swap-aggregator/trade-execution-adapter.ts',
};
const vendorMarkers = [
  '/node_modules/viem/',
  '/node_modules/abitype/',
  '/node_modules/ox/',
  '/node_modules/isows/',
  '/node_modules/ws/',
  '/node_modules/@noble/',
  '/node_modules/@scure/',
];

function normalize(value) {
  return value.replaceAll('\\', '/');
}

function gzipBytes(code) {
  return gzipSync(code).byteLength;
}

function staticClosure(rootFileName, chunksByFile) {
  const visited = new Set();
  const visit = (fileName) => {
    if (visited.has(fileName)) return;
    const chunk = chunksByFile.get(fileName);
    if (!chunk) return;
    visited.add(fileName);
    for (const dependency of chunk.imports) visit(dependency);
  };
  visit(rootFileName);
  return [...visited];
}

function summarizeFiles(fileNames, chunksByFile) {
  return {
    gzipBytes: fileNames.reduce((sum, fileName) => sum + gzipBytes(chunksByFile.get(fileName).code), 0),
    requests: fileNames.length,
  };
}

function findFeatureChunk(moduleMarker, chunks) {
  return chunks.find((chunk) => Object.keys(chunk.modules).some((id) => normalize(id).includes(moduleMarker)));
}

function duplicateModuleCount(chunks) {
  const counts = new Map();
  for (const chunk of chunks) {
    for (const id of Object.keys(chunk.modules)) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return [...counts.values()].filter((count) => count > 1).length;
}

async function measure(strategy) {
  process.env.W_EVM_CHUNK_STRATEGY = strategy;
  const result = await build({
    mode: 'production',
    logLevel: 'silent',
    build: { write: false },
  });
  const output = (Array.isArray(result) ? result : [result]).flatMap((entry) => entry.output);
  const chunks = output.filter((entry) => entry.type === 'chunk');
  const chunksByFile = new Map(chunks.map((chunk) => [chunk.fileName, chunk]));
  const features = Object.fromEntries(Object.entries(featureModules).map(([name, marker]) => {
    const root = findFeatureChunk(marker, chunks);
    return [name, root ? summarizeFiles(staticClosure(root.fileName, chunksByFile), chunksByFile) : null];
  }));
  const vendorFiles = chunks
    .filter((chunk) => Object.keys(chunk.modules).some((id) => vendorMarkers.some((marker) => normalize(id).includes(marker))))
    .map((chunk) => chunk.fileName);

  return {
    strategy,
    vendor: summarizeFiles(vendorFiles, chunksByFile),
    duplicateModules: duplicateModuleCount(chunks),
    features,
  };
}

const report = {
  generatedAt: new Date().toISOString(),
  results: [],
};

try {
  for (const strategy of strategies) report.results.push(await measure(strategy));
} finally {
  delete process.env.W_EVM_CHUNK_STRATEGY;
}

console.log(JSON.stringify(report, null, 2));
