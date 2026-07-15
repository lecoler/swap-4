import { readdir, readFile } from 'node:fs/promises';
import { extname, join, relative, resolve } from 'node:path';
import { findInternalRpcLeaks } from './lib/internal-rpc-leak.mjs';
import { mergeRpcNodeData, readRpcNodeData } from './lib/rpc-node-config.mjs';

const distRoot = resolve(process.cwd(), 'dist');
const scanExtensions = new Set(['.js', '.html', '.css', '.map']);

async function collectFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const fullPath = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await collectFiles(fullPath));
    else if (scanExtensions.has(extname(entry.name))) files.push(fullPath);
  }
  return files;
}

const internalData = await readRpcNodeData({ scope: 'internal', optional: true });
if (!internalData) {
  console.log('Internal RPC leak check passed (no local internal config).');
  process.exit(0);
}

const publicData = await readRpcNodeData();
mergeRpcNodeData(publicData, internalData);
const files = await collectFiles(distRoot);
const artifacts = await Promise.all(files.map(async (file) => ({
  file: relative(distRoot, file),
  content: await readFile(file, 'utf8'),
})));
const hits = findInternalRpcLeaks(artifacts, internalData);

if (hits.length) {
  console.error('Production bundle contains internal RPC data:');
  for (const hit of hits) console.error(`- node=${hit.nodeId}, artifact=${hit.file}`);
  process.exit(1);
}

console.log('Internal RPC leak check passed.');
