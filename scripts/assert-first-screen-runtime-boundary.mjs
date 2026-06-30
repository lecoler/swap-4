import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

const STRICT = process.argv.includes('--strict');
const ASSETS_DIR = path.resolve(process.cwd(), 'dist', 'assets');

const FORBIDDEN_SYMBOLS = [
  'simulateTokenTaxes',
  'TaxSimulationResult',
  'tryBuy',
  'trySell',
  'estimateBuyByBudget',
  'estimateSell',
  'w:tx-history',
  'tradeHistoryKey',
  'MAX_HISTORY_RECORDS',
  'runPostTxAggregateRefresh',
];

const DIAGNOSTIC_SYMBOLS = [
  'quoteBestExactInput',
  'swapBestExactInput',
  'swapExactInputWithRoute',
];

function newestAppChunk(files) {
  const appChunks = files
    .filter((file) => /^App-.*\.js$/.test(file.name))
    .sort((left, right) => right.mtimeMs - left.mtimeMs);
  return appChunks[0];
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
  const source = await readFile(chunkPath, 'utf8');
  const foundForbidden = FORBIDDEN_SYMBOLS.filter((symbol) => source.includes(symbol));
  const foundDiagnostic = DIAGNOSTIC_SYMBOLS.filter((symbol) => source.includes(symbol));

  console.log(`[first-screen-runtime] Scanned ${path.relative(process.cwd(), chunkPath)}`);
  console.log(`[first-screen-runtime] Forbidden symbols: ${foundForbidden.length ? foundForbidden.join(', ') : 'none'}`);
  console.log(`[first-screen-runtime] Diagnostic symbols: ${foundDiagnostic.length ? foundDiagnostic.join(', ') : 'none'}`);

  if (STRICT && foundForbidden.length) {
    console.error('[first-screen-runtime] Runtime-only symbols leaked into App chunk.');
    process.exit(1);
  }
}

main().catch((error) => {
  console.error('[first-screen-runtime] Scan failed.');
  console.error(error);
  process.exit(1);
});
