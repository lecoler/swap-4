import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { gzipSync } from 'node:zlib';
import { build } from 'vite';

const outputPath = path.resolve('.tmp/bundle-report-latest.json');
const moduleGraph = new Map();
const ONE_KIB = 1024;
const chainSpecificModulePatterns = {
  bsc: [
    /\/config\/profiles\/bsc\//,
    /\/domains\/quotes\/internal\//,
    /\/features\/swap\/modes\/(?:fourmeme|openfour|flap)\//,
    /\/features\/liquidity\/config\/(?:pancake|fstswap)\.ts$/,
    /\/features\/liquidity\/adapters\/v[23]\/(?:pancake|fstswap)-/,
  ],
  base: [
    /\/config\/profiles\/base\//,
    /\/domains\/handler\/handler-route-aware-/,
  ],
  ethereum: [
    /\/config\/profiles\/ethereum\//,
  ],
  arbitrum: [
    /\/config\/profiles\/arbitrum\//,
  ],
  pgp: [
    /\/config\/profiles\/pgp\//,
  ],
  xlayer: [
    /\/config\/profiles\/xlayer\//,
  ],
  robinhood: [
    /\/config\/profiles\/robinhood\//,
  ],
};
const normalizeModuleId = (moduleId) => path.relative(process.cwd(), moduleId.split('?', 1)[0]).replace(/\\/g, '/');
const result = await build({
  plugins: [{
    name: 'w-bundle-module-graph',
    moduleParsed(moduleInfo) {
      const id = normalizeModuleId(moduleInfo.id);
      if (!id.startsWith('src/')) return;
      moduleGraph.set(id, {
        staticImports: moduleInfo.importedIds.map(normalizeModuleId).sort(),
        dynamicImports: moduleInfo.dynamicallyImportedIds.map(normalizeModuleId).sort(),
      });
    },
  }],
  build: {
    write: false,
  },
});
const outputs = (Array.isArray(result) ? result : [result]).flatMap((item) => item.output);
const chunks = outputs
  .filter((item) => item.type === 'chunk')
  .map((chunk) => ({
    fileName: chunk.fileName,
    name: chunk.name,
    rawBytes: Buffer.byteLength(chunk.code),
    gzipBytes: gzipSync(chunk.code).byteLength,
    imports: chunk.imports,
    dynamicImports: chunk.dynamicImports,
    modules: Object.keys(chunk.modules)
      .map((moduleId) => path.relative(process.cwd(), moduleId).replace(/\\/g, '/'))
      .sort(),
    moduleSizes: Object.entries(chunk.modules)
      .map(([moduleId, size]) => ({
        moduleId: path.relative(process.cwd(), moduleId).replace(/\\/g, '/'),
        renderedBytes: size.renderedLength,
      }))
      .sort((left, right) => right.renderedBytes - left.renderedBytes),
  }))
  .sort((left, right) => right.gzipBytes - left.gzipBytes);
const assets = outputs
  .filter((item) => item.type === 'asset')
  .map((asset) => {
    const source = typeof asset.source === 'string' ? Buffer.from(asset.source) : Buffer.from(asset.source);
    return {
      fileName: asset.fileName,
      rawBytes: source.byteLength,
      gzipBytes: /\.(css|html|svg)$/i.test(asset.fileName) ? gzipSync(source).byteLength : null,
    };
  })
  .sort((left, right) => right.rawBytes - left.rawBytes);

function buildStaticChunkGraph(rootName) {
  const byFileName = new Map(chunks.map((chunk) => [chunk.fileName, chunk]));
  const root = chunks.find((chunk) => chunk.name === rootName);
  if (!root) return null;
  const queue = [root];
  const graph = [];
  const seen = new Set();
  while (queue.length) {
    const chunk = queue.shift();
    if (!chunk || seen.has(chunk.fileName)) continue;
    seen.add(chunk.fileName);
    graph.push({ fileName: chunk.fileName, name: chunk.name, gzipBytes: chunk.gzipBytes });
    for (const importedFile of chunk.imports) queue.push(byFileName.get(importedFile));
  }
  return {
    gzipBytes: graph.reduce((total, chunk) => total + chunk.gzipBytes, 0),
    smallChunks: graph.filter((chunk) => chunk.gzipBytes < ONE_KIB),
    chunks: graph,
  };
}

function buildNamedChunkSet(names) {
  const graph = names
    .map((name) => chunks.find((chunk) => chunk.name === name))
    .filter(Boolean)
    .map((chunk) => ({ fileName: chunk.fileName, name: chunk.name, gzipBytes: chunk.gzipBytes }));
  return {
    gzipBytes: graph.reduce((total, chunk) => total + chunk.gzipBytes, 0),
    smallChunks: graph.filter((chunk) => chunk.gzipBytes < ONE_KIB),
    chunks: graph,
  };
}

const staticGraphs = {
  App: buildStaticChunkGraph('App'),
  EvmShell: buildStaticChunkGraph('EvmShell'),
  SwapPage: buildStaticChunkGraph('SwapPage'),
  SolanaShell: buildStaticChunkGraph('SolanaShell'),
};
const runtimeClosures = {
  evmViemAndCrypto: buildNamedChunkSet(['evm-viem', 'evm-crypto']),
  evmViemStatic: buildStaticChunkGraph('evm-viem'),
};

function collectStaticEntryModules() {
  const byFileName = new Map(chunks.map((chunk) => [chunk.fileName, chunk]));
  return new Map(
    Object.entries(staticGraphs).map(([entryName, graph]) => [
      entryName,
      new Set(
        (graph?.chunks ?? []).flatMap((graphChunk) => byFileName.get(graphChunk.fileName)?.modules ?? []),
      ),
    ]),
  );
}

function collectChainSpecificModules() {
  const staticEntryModules = collectStaticEntryModules();
  return Object.fromEntries(
    Object.entries(chainSpecificModulePatterns).map(([chain, patterns]) => {
      const modules = [...new Set(chunks.flatMap((chunk) => chunk.modules))]
        .filter((moduleId) => patterns.some((pattern) => pattern.test(moduleId)))
        .map((moduleId) => ({
          moduleId,
          chunkNames: chunks.filter((chunk) => chunk.modules.includes(moduleId)).map((chunk) => chunk.name),
          staticEntries: [...staticEntryModules.entries()]
            .filter(([, modulesByEntry]) => modulesByEntry.has(moduleId))
            .map(([entryName]) => entryName),
        }))
        .sort((left, right) => left.moduleId.localeCompare(right.moduleId));
      return [chain, modules];
    }),
  );
}

const chainSpecificModules = collectChainSpecificModules();

await mkdir(path.dirname(outputPath), { recursive: true });
await writeFile(outputPath, `${JSON.stringify({
  generatedAt: new Date().toISOString(),
  chunks,
  assets,
  staticGraphs,
  runtimeClosures,
  chainSpecificModules,
  moduleGraph: Object.fromEntries([...moduleGraph.entries()].sort(([left], [right]) => left.localeCompare(right))),
}, null, 2)}\n`);

for (const chunk of chunks.slice(0, 15)) {
  console.log(
    `${chunk.name.padEnd(34)} gzip=${chunk.gzipBytes}B/${(chunk.gzipBytes / ONE_KIB).toFixed(2)}KiB modules=${chunk.modules.length} imports=${chunk.imports.length}`,
  );
}
for (const [name, graph] of Object.entries(staticGraphs)) {
  if (graph) {
    console.log(
      `${name.padEnd(34)} static=${graph.gzipBytes}B/${(graph.gzipBytes / ONE_KIB).toFixed(2)}KiB/${graph.chunks.length} chunks small<1KiB=${graph.smallChunks.length}`,
    );
  }
}
for (const [name, graph] of Object.entries(runtimeClosures)) {
  if (graph) {
    console.log(
      `${name.padEnd(34)} closure=${graph.gzipBytes}B/${(graph.gzipBytes / ONE_KIB).toFixed(2)}KiB/${graph.chunks.length} chunks`,
    );
  }
}
for (const [chain, modules] of Object.entries(chainSpecificModules)) {
  const staticReferences = modules.filter((module) => module.staticEntries.length > 0);
  console.log(
    `${`${chain}-specific`.padEnd(34)} modules=${modules.length} staticReferenced=${staticReferences.length}`,
  );
}
console.log(`Wrote ${outputPath}`);
