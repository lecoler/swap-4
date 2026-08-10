import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import {
  checkCssSource,
  checkTsxSource,
  findFlexGapRequirements,
  parseLeafCssRules,
} from './lib/css-compat.mjs';
import { checkStartupCompatibility } from './lib/startup-compat.mjs';

const sourceRoot = path.resolve(process.cwd(), 'src');
const flexGapFallbackPath = path.resolve(process.cwd(), 'src/styles/flex-gap-fallback.css');
const indexPath = path.resolve(process.cwd(), 'index.html');
const viteConfigPath = path.resolve(process.cwd(), 'vite.config.ts');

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
let flexGapFallbackSource = '';
const flexGapSelectors = [];

for (const absolutePath of files) {
  const relativePath = path.relative(process.cwd(), absolutePath).replaceAll('\\', '/');
  const source = await readFile(absolutePath, 'utf8');
  if (absolutePath.endsWith('.css')) {
    cssCount += 1;
    violations.push(...checkCssSource(source, relativePath));
    if (absolutePath === flexGapFallbackPath) {
      flexGapFallbackSource = source.replace(/\s+/g, ' ');
    } else {
      flexGapSelectors.push(...findFlexGapRequirements(source).map((requirement) => ({
        file: relativePath,
        ...requirement,
      })));
    }
  } else {
    tsxCount += 1;
    violations.push(...checkTsxSource(source, relativePath));
  }
}

const flexGapFallbackLayouts = new Map();
for (const rule of parseLeafCssRules(flexGapFallbackSource)) {
  const properties = new Set(rule.declarations.map((declaration) => declaration.property));
  const layout = properties.has('margin-left')
    ? 'row'
    : properties.has('margin-top')
      ? 'column'
      : properties.has('margin-bottom') && properties.has('margin-right')
        ? 'wrap'
        : undefined;
  if (!layout) continue;
  for (const branch of rule.selector.split(',').map((selector) => selector.trim())) {
    const match = branch.match(/^html\.no-flex-gap (.+) > \*(?: \+ \*)?$/);
    if (match) flexGapFallbackLayouts.set(match[1], layout);
  }
}

for (const { file, selector, layout } of flexGapSelectors) {
  if (!flexGapFallbackSource.includes(`html.no-flex-gap ${selector} >`)) {
    violations.push({
      file,
      line: 1,
      rule: 'flex-gap-selector',
      message: `flex 容器 "${selector}" 未登记到 src/styles/flex-gap-fallback.css`,
    });
  } else if (layout === 'mixed') {
    violations.push({
      file,
      line: 1,
      rule: 'flex-gap-axis',
      message: `flex 容器 "${selector}" 会切换行列方向，必须按对应媒体查询拆分 fallback`,
    });
  } else if (flexGapFallbackLayouts.get(selector) !== layout) {
    violations.push({
      file,
      line: 1,
      rule: 'flex-gap-axis',
      message: `flex 容器 "${selector}" 的 ${layout} fallback 轴登记错误`,
    });
  }
}

const indexSource = await readFile(indexPath, 'utf8');
const viteConfigSource = await readFile(viteConfigPath, 'utf8');
violations.push(...checkStartupCompatibility(indexSource, viteConfigSource));
for (const marker of [
  'probe.scrollHeight === 3',
  "classList.add('no-flex-gap')",
  "fallback.href = '__MUSKSWAP_FLEX_GAP_FALLBACK_URL__'",
]) {
  if (!indexSource.includes(marker)) {
    violations.push({
      file: 'index.html',
      line: 1,
      rule: 'flex-gap-bootstrap',
      message: `旧内核 flex gap 能力检测缺少 ${JSON.stringify(marker)}`,
    });
  }
}

for (const marker of [
  "createHash('sha256')",
  'createFlexGapFallbackAssetPlugin',
  'this.emitFile({',
  'transformIndexHtml(html)',
]) {
  if (!viteConfigSource.includes(marker)) {
    violations.push({
      file: 'vite.config.ts',
      line: 1,
      rule: 'flex-gap-build-asset',
      message: `flex gap 回退样式缺少内容哈希构建逻辑 ${JSON.stringify(marker)}`,
    });
  }
}

for (const marker of [
  "classList.add('pointer-input')",
  "classList.remove('pointer-input')",
  "addEventListener('touchstart'",
  "addEventListener('mousedown'",
  "addEventListener('keydown'",
]) {
  if (!indexSource.includes(marker)) {
    violations.push({
      file: 'index.html',
      line: 1,
      rule: 'focus-modality-bootstrap',
      message: `旧内核焦点输入方式检测缺少 ${JSON.stringify(marker)}`,
    });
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
