const REQUIRED_STARTUP_MARKERS = [
  'id="startup-browser-fallback"',
  'window.__MUSKSWAP_STARTUP__',
  'showStartupFailure',
  'Module script failed to load',
  'showStartupSlowLoading',
  'startupPendingResources',
  ': 60000',
  'vite:preloadError',
  'preloadReloadKey',
  'clearStartupTimeout',
];

const REQUIRED_BUILD_TARGET = 'es2020';

const REQUIRED_TARGETS = [
  {
    pattern: /\besbuild\s*:\s*\{\s*target\s*:\s*["']es2020["']/,
    rule: 'development-target',
    description: '开发源码转换',
  },
  {
    pattern: /\boptimizeDeps\s*:\s*\{[\s\S]*?\besbuildOptions\s*:\s*\{\s*target\s*:\s*["']es2020["']/,
    rule: 'dependency-target',
    description: '开发依赖预构建',
  },
];

const FORBIDDEN_CLASSIC_SCRIPT_SYNTAX = [
  { pattern: /=>/, description: 'arrow function' },
  { pattern: /\b(?:const|let|class|async|await|yield)\b/, description: 'modern declaration or function syntax' },
  { pattern: /`/, description: 'template literal' },
  { pattern: /\?\.|\?\?/, description: 'optional chaining or nullish coalescing' },
  { pattern: /\.\.\./, description: 'spread or rest syntax' },
  { pattern: /\b(?:\d+|0[xob][0-9a-f]+)n\b/i, description: 'BigInt literal' },
  { pattern: /,\s*\)/, description: 'trailing function-call comma' },
  {
    pattern: /\bfunction\s*(?:[A-Za-z_$][\w$]*)?\s*\([^)]*=[^)]*\)/,
    description: 'default function parameter',
  },
];

export function extractClassicInlineScripts(htmlSource) {
  return [...htmlSource.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
    .filter((match) => {
      if (/\bsrc\s*=/i.test(match[1])) return false;
      const type = match[1].match(/\btype\s*=\s*["']([^"']+)["']/i)?.[1].trim();
      return !type || /^(?:text|application)\/(?:java|ecma)script$/i.test(type);
    })
    .map((match) => match[2]);
}

export function checkStartupCompatibility(indexSource, viteConfigSource) {
  const violations = [];
  const classicScripts = extractClassicInlineScripts(indexSource);

  if (classicScripts.length === 0) {
    violations.push({
      file: 'index.html',
      line: 1,
      rule: 'startup-bootstrap',
      message: '缺少可在旧 WebView 中执行的经典启动脚本',
    });
  }

  for (const marker of REQUIRED_STARTUP_MARKERS) {
    if (!indexSource.includes(marker)) {
      violations.push({
        file: 'index.html',
        line: 1,
        rule: 'startup-fallback',
        message: `启动白屏降级缺少 ${JSON.stringify(marker)}`,
      });
    }
  }

  for (const classicScript of classicScripts) {
    for (const { pattern, description } of FORBIDDEN_CLASSIC_SCRIPT_SYNTAX) {
      if (pattern.test(classicScript)) {
        violations.push({
          file: 'index.html',
          line: 1,
          rule: 'startup-syntax',
          message: `经典启动脚本包含旧 WebView 无法解析的 ${description}`,
        });
      }
    }
  }

  for (const target of REQUIRED_TARGETS) {
    if (!target.pattern.test(viteConfigSource)) {
      violations.push({
        file: 'vite.config.ts',
        line: 1,
        rule: target.rule,
        message: `${target.description}目标必须保持项目兼容基线：${REQUIRED_BUILD_TARGET}`,
      });
    }
  }

  const targetMatch = viteConfigSource.match(
    /\bbuild\s*:\s*\{[\s\S]*?\btarget\s*:\s*["']([^"']+)["']/,
  );
  if (!targetMatch || targetMatch[1] !== REQUIRED_BUILD_TARGET) {
    violations.push({
      file: 'vite.config.ts',
      line: 1,
      rule: 'build-target',
      message: `生产构建目标必须保持项目兼容基线：${REQUIRED_BUILD_TARGET}`,
    });
  }

  return violations;
}
