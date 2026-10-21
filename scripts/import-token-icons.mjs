// Import user-provided token icons under the existing static-image budget.
// Usage: node scripts/import-token-icons.mjs <chainId> <manifest.json> [node-module-directory]
// Pool logos: node scripts/import-token-icons.mjs --pools <manifest.json> [node-module-directory]
// Recompress existing lossless icons: --optimize [node-module-directory] [--write]
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';

const [chainId, manifest, modules] = process.argv.slice(2);
const optimize = chainId === '--optimize';
const pools = chainId === '--pools';
if (!optimize && ((!pools && !/^\d+$/.test(chainId ?? '')) || !manifest)) throw Error('Provide chain ID or --pools and an icon manifest');
const moduleDirectory = optimize ? (manifest === '--write' ? undefined : manifest) : modules;
const require = createRequire(moduleDirectory ? path.resolve(moduleDirectory, 'token-icons.cjs') : import.meta.url);
const sharp = require('sharp');
const root = path.resolve('public');
const webpOptions = { quality: 80, alphaQuality: 100, effort: 6, smartSubsample: true };
if (optimize) {
  const report = [];
  for (const directory of ['assets/tokens', 'assets/pools']) {
    for (const name of await fs.readdir(path.join(root, directory), { recursive: true })) {
      if (!name.endsWith('.webp')) continue;
      const file = path.join(root, directory, name), source = await fs.readFile(file);
      // Never repeatedly recompress an already lossy icon.
      let lossless = false;
      for (let offset = 12; offset + 8 <= source.length;) {
        if (source.toString('ascii', offset, offset + 4) === 'VP8L') lossless = true;
        const size = source.readUInt32LE(offset + 4);offset += 8 + size + (size & 1);
      }
      if (!lossless) continue;
      const metadata = await sharp(source).metadata();
      if ((metadata.pages ?? 1) !== 1) throw Error(`Animated icon: ${file}`);
      const bytes = await sharp(source).webp(webpOptions).toBuffer();
      if (bytes.length >= source.length) continue;
      if (process.argv.includes('--write')) await fs.writeFile(file, bytes);
      report.push({ file: path.relative(root, file).replaceAll('\\', '/'), before: source.length, after: bytes.length });
    }
  }
  await fs.mkdir('.tmp', { recursive: true });
  await fs.writeFile('.tmp/icon-optimization.json', JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ written: process.argv.includes('--write'), icons: report.length,
    savedBytes: report.reduce((total, row) => total + row.before - row.after, 0) }));
  process.exit(0);
}
const directory = pools ? 'assets/pools' : `assets/tokens/${chainId}`;
const target = path.join(root, directory);
const maxDimension = pools ? 64 : 112;
const maxBytes = (pools ? 8 : 12) * 1024;
const rows = JSON.parse(await fs.readFile(manifest, 'utf8'));
const names = new Set();
for (const row of rows) {
  if (!/^[a-z0-9_-]+$/i.test(row.symbol) || (!pools && !/^0x[0-9a-f]{40}$/i.test(row.address))
    || new URL(row.url).protocol !== 'https:') throw Error('Invalid icon entry');
  if (row.file && (!/\.(png|jpe?g|webp)$/i.test(row.file) || /(^|[\\/])[^\\/]*\.env(?:\.|$)/i.test(row.file))) {
    throw Error('Local icon must be an image file');
  }
  row.filename = `${row.symbol.toLowerCase()}.webp`;
  if (names.has(row.filename)) throw Error(`Duplicate icon filename: ${row.filename}`);
  names.add(row.filename);
}
const hashes = new Map();
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
for (const file of await fs.readdir(path.join(root, 'assets'), { recursive: true })) {
  if (!/\.(png|jpe?g|webp|svg)$/i.test(file)) continue;
  const absolute = path.join(root, 'assets', file);
  hashes.set(hash(await fs.readFile(absolute)), `/${path.relative(root, absolute).replaceAll('\\', '/')}`);
}
await fs.mkdir(target, { recursive: true });
const report = [];
for (const row of rows) {
  let source;
  if (row.file) source = await fs.readFile(row.file);
  else {
    const response = await fetch(row.url, { signal: AbortSignal.timeout(30_000) });
    if (!response.ok) throw Error(`${row.symbol}: HTTP ${response.status}`);
    source = Buffer.from(await response.arrayBuffer());
  }
  const metadata = await sharp(source).metadata();
  if (!['png', 'jpeg', 'webp'].includes(metadata.format) || (metadata.pages ?? 1) !== 1) throw Error(`${row.symbol}: unsupported raster`);
  const resized = () => sharp(source).rotate().resize({ width: maxDimension, height: maxDimension, fit: 'inside', withoutEnlargement: true });
  const lossless = await resized().webp({ lossless: true, effort: 6 }).toBuffer();
  let bytes = await resized().webp(webpOptions).toBuffer();
  if (lossless.length < bytes.length) bytes = lossless;
  if (bytes.length > maxBytes) bytes = await resized().webp({ ...webpOptions, quality: 70 }).toBuffer();
  if (bytes.length > maxBytes) throw Error(`${row.symbol}: exceeds ${maxBytes / 1024} KiB budget`);
  const digest = hash(bytes);
  let logoUrl = hashes.get(digest);
  if (!logoUrl) {
    logoUrl = `/${directory}/${row.filename}`;
    for (const [oldHash, oldPath] of hashes) if (oldPath === logoUrl) hashes.delete(oldHash);
    await fs.writeFile(path.join(target, row.filename), bytes);
    hashes.set(digest, logoUrl);
  }
  report.push({ symbol: row.symbol, address: row.address, sourceUrl: row.url, logoUrl, bytes: bytes.length, sha256: digest });
  console.log(row.symbol, logoUrl, bytes.length);
}
await fs.mkdir('.tmp', { recursive: true });
await fs.writeFile(pools ? '.tmp/pool-icons.json' : `.tmp/token-icons-${chainId}.json`, JSON.stringify(report, null, 2) + '\n');
