import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';

const root = process.cwd();
const assetsRoot = path.join(root, 'public', 'assets');
const forbiddenFixtureRoot = path.join(root, 'public', 'testResources');

const budgets = [
  { prefix: 'icons/footer/certik.png', maxBytes: 10 * 1024, maxDimension: 128 },
  { prefix: 'pools/', maxBytes: 30 * 1024, maxDimension: 256 },
  { prefix: 'risk/', maxBytes: 25 * 1024, maxDimension: 256 },
  { prefix: 'chains/', maxBytes: 25 * 1024, maxDimension: 256 },
  { prefix: 'tokens/', maxBytes: 30 * 1024, maxDimension: 320 },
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

function readDimensions(buffer, extension) {
  if (extension === '.png') return readPngDimensions(buffer);
  if (extension === '.jpg' || extension === '.jpeg') return readJpegDimensions(buffer);
  return undefined;
}

if (await exists(forbiddenFixtureRoot)) {
  throw new Error('public/testResources must not be shipped. Keep static-data fixtures under tests/fixtures/static-data.');
}

const violations = [];
for (const file of await walk(assetsRoot)) {
  const relative = path.relative(assetsRoot, file).replaceAll('\\', '/');
  const budget = budgets.find((candidate) => relative === candidate.prefix || relative.startsWith(candidate.prefix));
  if (!budget) continue;
  const info = await stat(file);
  const buffer = await readFile(file);
  const dimensions = readDimensions(buffer, path.extname(file).toLowerCase());
  if (info.size > budget.maxBytes) {
    violations.push(`${relative}: ${(info.size / 1024).toFixed(1)} KiB > ${budget.maxBytes / 1024} KiB`);
  }
  if (dimensions && Math.max(dimensions.width, dimensions.height) > budget.maxDimension) {
    violations.push(`${relative}: ${dimensions.width}x${dimensions.height} > ${budget.maxDimension}px`);
  }
}

if (violations.length > 0) {
  throw new Error(`Static image budget exceeded:\n${violations.map((item) => `- ${item}`).join('\n')}`);
}

console.log('Static image budget check passed.');
