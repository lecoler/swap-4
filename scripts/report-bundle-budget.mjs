import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { gzipSync } from 'node:zlib';
import { build } from 'vite';

const outputPath = path.resolve('.tmp/bundle-report-latest.json');
const result = await build({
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

await mkdir(path.dirname(outputPath), { recursive: true });
await writeFile(outputPath, `${JSON.stringify({
  generatedAt: new Date().toISOString(),
  chunks,
  assets,
}, null, 2)}\n`);

for (const chunk of chunks.slice(0, 15)) {
  console.log(
    `${chunk.name.padEnd(34)} gzip=${(chunk.gzipBytes / 1024).toFixed(2)}KB modules=${chunk.modules.length} imports=${chunk.imports.length}`,
  );
}
console.log(`Wrote ${outputPath}`);
