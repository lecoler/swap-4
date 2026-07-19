import { readdir, readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../dist/', import.meta.url));
const forbidden = [
  'logDevEvent',
  '[w-debug:',
  'dev-event-log',
  'console.debug',
  '[rpc-selection]',
  '[quote-timing]',
  'swap-quote-timing',
  'token-selector:intent',
  'best-refresh:queued',
  'quote:displayed',
  'VITE_DEBUG_QUOTE_TIMING',
  'aggregate3:queue:item',
  'aggregate3:start',
  'aggregate3:end',
  'aggregate3:error',
  'aggregate3Value:start',
  'aggregate3Value:end',
  'aggregate3Value:error',
  'estimate-gas:error',
  'task:register',
  'task:run:start',
  'task:run:end',
  'idle:scheduled',
  'idle:run',
];
const scanExtensions = new Set(['.js', '.html', '.css', '.map']);

async function collectFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...await collectFiles(fullPath));
      continue;
    }
    if (scanExtensions.has(extname(entry.name))) files.push(fullPath);
  }
  return files;
}

const files = await collectFiles(root);
const hits = [];
for (const file of files) {
  const content = await readFile(file, 'utf8');
  for (const needle of forbidden) {
    // 只扫描调试专属标记，避免误伤正常业务字符串。
    if (content.includes(needle)) hits.push(`${file}: ${needle}`);
  }
}

if (hits.length) {
  console.error('Production bundle contains dev event log markers:');
  for (const hit of hits) console.error(`- ${hit}`);
  process.exit(1);
}

console.log('Production bundle is free of dev event log markers.');
