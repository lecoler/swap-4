import { createHash } from 'node:crypto';
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';

const root = process.cwd();
const publicRoot = path.join(root, 'public');
const forbiddenFixtureRoot = path.join(root, 'public', 'testResources');
const imageExtensions = new Set(['.avif', '.ico', '.jpeg', '.jpg', '.png', '.svg', '.webp']);
const runtimeSourceExtensions = new Set(['.css', '.html', '.ts', '.tsx']);
const referenceSourceExtensions = new Set(['.css', '.html', '.md', '.mjs', '.ts', '.tsx']);
const plannedUnreferencedImages = new Set([
  '/assets/chains/xlayer.webp',
  '/assets/pools/dyorswap.webp',
  '/assets/pools/okiev2.webp',
  '/assets/pools/potatoswap.webp',
  '/assets/pools/xls.webp',
]);
const implicitPublicImages = new Set(['/favicon.ico']);

const budgets = [
  { prefix: 'logo.webp', maxBytes: 10 * 1024, maxDimension: 96 },
  { prefix: 'assets/icons/footer/', maxBytes: 10 * 1024, maxDimension: 128 },
  { prefix: 'assets/pools/', maxBytes: 8 * 1024, maxDimension: 64 },
  { prefix: 'assets/risk/', maxBytes: 25 * 1024, maxDimension: 100 },
  { prefix: 'assets/chains/', maxBytes: 10 * 1024, maxDimension: 96 },
  { prefix: 'assets/shared/', maxBytes: 12 * 1024, maxDimension: 112 },
  { prefix: 'assets/tokens/', maxBytes: 12 * 1024, maxDimension: 112 },
];

async function exists(target) {
  try {
    await stat(target);
    return true;
  } catch (error) {
    if (error?.code === 'ENOENT') return false;
    throw error;
  }
}

async function walk(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(entries.map(async (entry) => {
    const target = path.join(directory, entry.name);
    return entry.isDirectory() ? walk(target) : [target];
  }));
  return nested.flat();
}

function readPngDimensions(buffer) {
  if (buffer.length < 24 || buffer.toString('ascii', 1, 4) !== 'PNG') return undefined;
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

function readJpegDimensions(buffer) {
  if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) return undefined;
  let offset = 2;
  while (offset + 8 < buffer.length) {
    if (buffer[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = buffer[offset + 1];
    const length = buffer.readUInt16BE(offset + 2);
    if (marker >= 0xc0 && marker <= 0xc3) {
      return { width: buffer.readUInt16BE(offset + 7), height: buffer.readUInt16BE(offset + 5) };
    }
    if (length < 2) break;
    offset += 2 + length;
  }
  return undefined;
}

function readUInt24LE(buffer, offset) {
  return buffer[offset] | (buffer[offset + 1] << 8) | (buffer[offset + 2] << 16);
}

function readWebpDimensions(buffer) {
  if (
    buffer.length < 30
    || buffer.toString('ascii', 0, 4) !== 'RIFF'
    || buffer.toString('ascii', 8, 12) !== 'WEBP'
  ) {
    return undefined;
  }
  let offset = 12;
  while (offset + 8 <= buffer.length) {
    const chunkType = buffer.toString('ascii', offset, offset + 4);
    const chunkSize = buffer.readUInt32LE(offset + 4);
    const dataOffset = offset + 8;
    if (chunkType === 'VP8X' && dataOffset + 10 <= buffer.length) {
      return {
        width: readUInt24LE(buffer, dataOffset + 4) + 1,
        height: readUInt24LE(buffer, dataOffset + 7) + 1,
      };
    }
    if (
      chunkType === 'VP8 '
      && dataOffset + 10 <= buffer.length
      && buffer[dataOffset + 3] === 0x9d
      && buffer[dataOffset + 4] === 0x01
      && buffer[dataOffset + 5] === 0x2a
    ) {
      return {
        width: buffer.readUInt16LE(dataOffset + 6) & 0x3fff,
        height: buffer.readUInt16LE(dataOffset + 8) & 0x3fff,
      };
    }
    if (chunkType === 'VP8L' && dataOffset + 5 <= buffer.length && buffer[dataOffset] === 0x2f) {
      const packed = buffer.readUInt32LE(dataOffset + 1);
      return {
        width: (packed & 0x3fff) + 1,
        height: ((packed >> 14) & 0x3fff) + 1,
      };
    }
    offset = dataOffset + chunkSize + (chunkSize % 2);
  }
  return undefined;
}

function readAvifDimensions(buffer) {
  const ispe = Buffer.from('ispe');
  let offset = buffer.indexOf(ispe);
  while (offset >= 4) {
    if (offset + 16 <= buffer.length) {
      const boxSize = buffer.readUInt32BE(offset - 4);
      const width = buffer.readUInt32BE(offset + 8);
      const height = buffer.readUInt32BE(offset + 12);
      if (boxSize >= 20 && width > 0 && height > 0) return { width, height };
    }
    offset = buffer.indexOf(ispe, offset + ispe.length);
  }
  return undefined;
}

function detectRasterFormat(buffer) {
  if (readPngDimensions(buffer)) return 'png';
  if (readJpegDimensions(buffer)) return 'jpeg';
  if (readWebpDimensions(buffer)) return 'webp';
  if (
    buffer.length >= 16
    && buffer.toString('ascii', 4, 8) === 'ftyp'
    && /^(avif|avis)$/.test(buffer.toString('ascii', 8, 12))
  ) {
    return 'avif';
  }
  return undefined;
}

function readDimensions(buffer, extension) {
  if (extension === '.png') return readPngDimensions(buffer);
  if (extension === '.jpg' || extension === '.jpeg') return readJpegDimensions(buffer);
  if (extension === '.webp') return readWebpDimensions(buffer);
  if (extension === '.avif') return readAvifDimensions(buffer);
  return undefined;
}

async function collectTextFiles(directory, extensions) {
  if (!await exists(directory)) return [];
  const files = await walk(directory);
  return files.filter((file) => extensions.has(path.extname(file).toLowerCase()));
}

async function collectAssetReferences(files, includeUnquoted = false) {
  const references = new Set();
  for (const file of files) {
    const content = await readFile(file, 'utf8');
    if (includeUnquoted) {
      for (const match of content.matchAll(/(?<![A-Za-z0-9_.-])\/(?:assets\/)?[A-Za-z0-9._/-]+\.(?:avif|ico|jpeg|jpg|png|svg|webp)(?![A-Za-z0-9_.-])/gi)) {
        references.add(match[0]);
      }
    }
    for (const match of content.matchAll(/(['"`])(\/(?:assets\/)?[^'"`\r\n]+\.(?:avif|ico|jpeg|jpg|png|svg|webp))\1/gi)) {
      references.add(match[2]);
    }
  }
  return references;
}

if (await exists(forbiddenFixtureRoot)) {
  throw new Error('public/testResources must not be shipped. Keep static-data fixtures under tests/fixtures/static-data.');
}

const violations = [];
const publicFiles = await walk(publicRoot);
const imageFiles = publicFiles.filter((file) => imageExtensions.has(path.extname(file).toLowerCase()));
const sharedAssetByStem = new Map(
  imageFiles
    .map((file) => path.relative(publicRoot, file).replaceAll('\\', '/'))
    .filter((relative) => relative.startsWith('assets/shared/'))
    .map((relative) => [path.parse(relative).name.toLowerCase(), relative]),
);
const hashes = new Map();
for (const file of imageFiles) {
  const relative = path.relative(publicRoot, file).replaceAll('\\', '/');
  if (relative.startsWith('assets/tokens/')) {
    const canonicalSharedAsset = sharedAssetByStem.get(path.parse(relative).name.toLowerCase());
    if (canonicalSharedAsset) {
      violations.push(
        `${relative}: chain-scoped image shadows shared asset ${canonicalSharedAsset}`,
      );
    }
  }
  const budget = budgets.find((candidate) => relative === candidate.prefix || relative.startsWith(candidate.prefix));
  const info = await stat(file);
  const buffer = await readFile(file);
  const hash = createHash('sha256').update(buffer).digest('hex');
  const duplicatePaths = hashes.get(hash) ?? [];
  duplicatePaths.push(relative);
  hashes.set(hash, duplicatePaths);
  if (!budget) continue;
  const extension = path.extname(file).toLowerCase();
  const dimensions = readDimensions(buffer, extension);
  const expectedFormat = {
    '.avif': 'avif',
    '.jpeg': 'jpeg',
    '.jpg': 'jpeg',
    '.png': 'png',
    '.webp': 'webp',
  }[extension];
  if (expectedFormat && detectRasterFormat(buffer) !== expectedFormat) {
    violations.push(`${relative}: file signature does not match ${extension}`);
  }
  if (['.avif', '.jpeg', '.jpg', '.png', '.webp'].includes(extension) && !dimensions) {
    violations.push(`${relative}: unable to read raster dimensions`);
  }
  if (info.size > budget.maxBytes) {
    violations.push(`${relative}: ${(info.size / 1024).toFixed(1)} KiB > ${budget.maxBytes / 1024} KiB`);
  }
  if (dimensions && Math.max(dimensions.width, dimensions.height) > budget.maxDimension) {
    violations.push(`${relative}: ${dimensions.width}x${dimensions.height} > ${budget.maxDimension}px`);
  }
}

for (const duplicatePaths of hashes.values()) {
  if (duplicatePaths.length > 1) {
    violations.push(`duplicate image bytes: ${duplicatePaths.sort().join(', ')}`);
  }
}

const runtimeFiles = [
  ...(await collectTextFiles(path.join(root, 'src'), runtimeSourceExtensions)),
  path.join(root, 'index.html'),
];
const runtimeReferences = await collectAssetReferences(runtimeFiles);
for (const reference of runtimeReferences) {
  const target = path.join(publicRoot, reference.slice(1));
  if (!await exists(target)) violations.push(`missing referenced asset: ${reference}`);
}

const referenceFiles = [
  ...runtimeFiles,
  ...(await collectTextFiles(path.join(root, 'tests'), referenceSourceExtensions)),
  ...(await collectTextFiles(path.join(root, 'docs'), referenceSourceExtensions)),
];
const allReferences = await collectAssetReferences(referenceFiles, true);
const unreferenced = imageFiles
  .map((file) => `/${path.relative(publicRoot, file).replaceAll('\\', '/')}`)
  .filter((reference) => (
    !allReferences.has(reference)
    && !plannedUnreferencedImages.has(reference)
    && !implicitPublicImages.has(reference)
  ))
  .sort();

if (violations.length > 0) {
  throw new Error(`Static image budget exceeded:\n${violations.map((item) => `- ${item}`).join('\n')}`);
}

if (unreferenced.length > 0) {
  console.warn(`Unreferenced public images (review only):\n${unreferenced.map((item) => `- ${item}`).join('\n')}`);
}

console.log('Static image budget check passed.');
