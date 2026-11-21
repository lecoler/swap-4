import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

const ROOT = process.cwd();
const SOURCE_ROOT = path.join(ROOT, 'src');
const REGISTRY_FILES = new Set([
  'src/shared/storage/local-storage-keys.ts',
  'src/shared/storage/local-storage-evm-keys.ts',
  'src/shared/storage/local-storage-solana-keys.ts',
]);
const ALLOWED_NON_LOCAL_STORAGE_LITERALS = new Map([
  ['src/ecosystems/evm/domains/limit-orders/wallet-session.ts', new Set(['w.bscLimitSession.v1'])],
  ['src/shared/storage/local-storage-startup.ts', new Set(['w.storageProbe.v1'])],
  ['src/shared/static-data/persistent-cache.ts', new Set(['w.staticDataCache.v1'])],
  ['src/ecosystems/evm/features/approval-management/approval-cache.ts', new Set(['w.approvalManagement.v1'])],
  ['src/ecosystems/evm/domains/quotes/cache/swap-cache-database.ts', new Set(['w.swapCache.v2'])],
  ['src/ecosystems/evm/domains/handler/handler-tax-persistent-cache.ts', new Set(['w.handlerTaxCache.v1'])],
  ['src/ecosystems/evm/domains/rpc/rpc-health-store.ts', new Set(['w.rpc-health.v1'])],
]);

async function sourceFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(entries.map(async (entry) => {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(target);
    return /\.(?:ts|tsx)$/.test(entry.name) ? [target] : [];
  }));
  return nested.flat();
}

function storageKeyLiterals(source) {
  const values = [];
  const literalPattern = /'([^'\r\n]*)'|"([^"\r\n]*)"|`([^`\r\n]*)`/g;
  for (const match of source.matchAll(literalPattern)) {
    const value = match[1] ?? match[2] ?? match[3] ?? '';
    if (value.startsWith('w.') || value.startsWith('w:')) values.push(value);
  }
  return values;
}

const violations = [];
const registeredKeys = new Set();
for (const registryFile of REGISTRY_FILES) {
  const source = await readFile(path.join(ROOT, registryFile), 'utf8');
  for (const key of storageKeyLiterals(source)) registeredKeys.add(key);
}

for (const file of await sourceFiles(SOURCE_ROOT)) {
  const relative = path.relative(ROOT, file).replaceAll(path.sep, '/');
  if (REGISTRY_FILES.has(relative)) continue;
  const allowed = ALLOWED_NON_LOCAL_STORAGE_LITERALS.get(relative) ?? new Set();
  const source = await readFile(file, 'utf8');
  for (const key of storageKeyLiterals(source)) {
    if (!allowed.has(key) && !registeredKeys.has(key)) violations.push(`${relative}: ${key}`);
  }
}

if (violations.length > 0) {
  console.error('发现未注册的项目存储键。localStorage 键必须集中声明在 local-storage-*-keys.ts：');
  for (const violation of violations) console.error(`- ${violation}`);
  process.exitCode = 1;
} else {
  console.log('localStorage key registry check passed.');
}
