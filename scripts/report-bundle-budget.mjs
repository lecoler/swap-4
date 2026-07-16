import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { gzipSync } from 'node:zlib';
import { build } from 'vite';

const outputPath = path.resolve('.tmp/bundle-report-latest.json');
const moduleGraph = new Map();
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
    chunks: graph,
  };
}

const staticGraphs = {
  App: buildStaticChunkGraph('App'),
  EvmShell: buildStaticChunkGraph('EvmShell'),
  SwapPage: buildStaticChunkGraph('SwapPage'),
  SolanaShell: buildStaticChunkGraph('SolanaShell'),
};

await mkdir(path.dirname(outputPath), { recursive: true });
await writeFile(outputPath, `${JSON.stringify({
  generatedAt: new Date().toISOString(),
  chunks,
  assets,
  staticGraphs,
  moduleGraph: Object.fromEntries([...moduleGraph.entries()].sort(([left], [right]) => left.localeCompare(right))),
}, null, 2)}\n`);

for (const chunk of chunks.slice(0, 15)) {
  console.log(
    `${chunk.name.padEnd(34)} gzip=${(chunk.gzipBytes / 1024).toFixed(2)}KB modules=${chunk.modules.length} imports=${chunk.imports.length}`,
  );
}
for (const [name, graph] of Object.entries(staticGraphs)) {
  if (graph) console.log(`${name.padEnd(34)} static=${(graph.gzipBytes / 1024).toFixed(2)}KB/${graph.chunks.length} chunks`);
}
console.log(`Wrote ${outputPath}`);
