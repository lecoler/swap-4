import { createHash } from 'node:crypto';
import { access, readFile } from 'node:fs/promises';
import path from 'node:path';

const root = process.cwd();
const sourcePath = path.join(root, 'src', 'styles', 'flex-gap-fallback.css');
const distRoot = path.join(root, 'dist');
const distIndexPath = path.join(distRoot, 'index.html');
const source = await readFile(sourcePath);
const contentHash = createHash('sha256').update(source).digest('hex').slice(0, 12);
const outputRelativePath = `assets/flex-gap-fallback-${contentHash}.css`;
const outputPath = path.join(distRoot, ...outputRelativePath.split('/'));
const distIndex = await readFile(distIndexPath, 'utf8');
const output = await readFile(outputPath);

if (!distIndex.includes(`fallback.href = '/${outputRelativePath}'`)) {
  throw new Error(`dist/index.html does not reference /${outputRelativePath}`);
}
if (distIndex.includes('__MUSKSWAP_FLEX_GAP_FALLBACK_URL__')) {
  throw new Error('dist/index.html still contains the flex-gap fallback URL placeholder');
}
if (!source.equals(output)) {
  throw new Error(`${outputRelativePath} does not match src/styles/flex-gap-fallback.css`);
}

try {
  await access(path.join(distRoot, 'flex-gap-fallback.css'));
  throw new Error('dist/flex-gap-fallback.css must not be emitted without a content hash');
} catch (error) {
  if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
    // Expected: only the content-hashed fallback asset may be emitted.
  } else {
    throw error;
  }
}

console.log(`Flex-gap fallback build asset check passed (${outputRelativePath}).`);
