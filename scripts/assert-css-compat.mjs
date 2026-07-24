import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { checkCssSource, checkTsxSource } from './lib/css-compat.mjs';

const sourceRoot = path.resolve(process.cwd(), 'src');

async function collectSourceFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = await Promise.all(entries.map(async (entry) => {
    const absolutePath = path.join(directory, entry.name);
    if (entry.isDirectory()) return collectSourceFiles(absolutePath);
    return /\.(?:css|tsx)$/.test(entry.name) ? [absolutePath] : [];
  }));
  return files.flat();
}

const files = await collectSourceFiles(sourceRoot);
const violations = [];
let cssCount = 0;
let tsxCount = 0;

for (const absolutePath of files) {
  const relativePath = path.relative(process.cwd(), absolutePath).replaceAll('\\', '/');
  const source = await readFile(absolutePath, 'utf8');
  if (absolutePath.endsWith('.css')) {
    cssCount += 1;
    violations.push(...checkCssSource(source, relativePath));
  } else {
    tsxCount += 1;
    violations.push(...checkTsxSource(source, relativePath));
  }
}

if (violations.length > 0) {
  console.error('CSS/交互状态兼容检查失败：');
  for (const violation of violations) {
    console.error(`- ${violation.file}:${violation.line} [${violation.rule}] ${violation.message}`);
  }
  process.exit(1);
}

console.log(`CSS/交互状态兼容检查通过（${cssCount} 个 CSS，${tsxCount} 个 TSX）。`);
