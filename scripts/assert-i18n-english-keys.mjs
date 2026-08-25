import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import vm from 'node:vm';

const ROOT = process.cwd();
const SRC_DIR = path.join(ROOT, 'src');
const LOCALE_FILES = {
  'zh-CN': [
    ['app', path.join(SRC_DIR, 'shared/i18n/locales/zh-CN-app.ts'), 'zhCNApp'],
    ['evm', path.join(SRC_DIR, 'shared/i18n/locales/zh-CN-evm.ts'), 'zhCNEvm'],
    ['evm-deferred', path.join(SRC_DIR, 'shared/i18n/locales/zh-CN-evm-deferred.ts'), 'zhCNEvmDeferred'],
    ['solana', path.join(SRC_DIR, 'shared/i18n/locales/zh-CN-solana.ts'), 'zhCNSolana'],
    ['liquidity', path.join(SRC_DIR, 'shared/i18n/locales/zh-CN-liquidity.ts'), 'zhCNLiquidity'],
  ],
  'zh-TW': [
    ['app', path.join(SRC_DIR, 'shared/i18n/locales/zh-TW-app.ts'), 'zhTWApp'],
    ['evm', path.join(SRC_DIR, 'shared/i18n/locales/zh-TW-evm.ts'), 'zhTWEvm'],
    ['evm-deferred', path.join(SRC_DIR, 'shared/i18n/locales/zh-TW-evm-deferred.ts'), 'zhTWEvmDeferred'],
    ['solana', path.join(SRC_DIR, 'shared/i18n/locales/zh-TW-solana.ts'), 'zhTWSolana'],
    ['liquidity', path.join(SRC_DIR, 'shared/i18n/locales/zh-TW-liquidity.ts'), 'zhTWLiquidity'],
  ],
  'ko-KR': [
    ['app', path.join(SRC_DIR, 'shared/i18n/locales/ko-KR-app.ts'), 'koKRApp'],
    ['evm', path.join(SRC_DIR, 'shared/i18n/locales/ko-KR-evm.ts'), 'koKREvm'],
    ['evm-deferred', path.join(SRC_DIR, 'shared/i18n/locales/ko-KR-evm-deferred.ts'), 'koKREvmDeferred'],
    ['solana', path.join(SRC_DIR, 'shared/i18n/locales/ko-KR-solana.ts'), 'koKRSolana'],
    ['liquidity', path.join(SRC_DIR, 'shared/i18n/locales/ko-KR-liquidity.ts'), 'koKRLiquidity'],
  ],
  'ja-JP': [
    ['app', path.join(SRC_DIR, 'shared/i18n/locales/ja-JP-app.ts'), 'jaJPApp'],
    ['evm', path.join(SRC_DIR, 'shared/i18n/locales/ja-JP-evm.ts'), 'jaJPEvm'],
    ['evm-deferred', path.join(SRC_DIR, 'shared/i18n/locales/ja-JP-evm-deferred.ts'), 'jaJPEvmDeferred'],
    ['solana', path.join(SRC_DIR, 'shared/i18n/locales/ja-JP-solana.ts'), 'jaJPSolana'],
    ['liquidity', path.join(SRC_DIR, 'shared/i18n/locales/ja-JP-liquidity.ts'), 'jaJPLiquidity'],
  ],
};

const ALLOWED_DYNAMIC_CALLS = [
  /^t\(route\.labelKey\)$/,
  /^t\(RISK_INDICATOR_LABELS\[/,
  /^t\(value \? 'Yes' : 'No'\)$/,
  /^t\(item\.labelKey\)$/,
  /^t\(item\.descriptionKey\)$/,
  /^t\(spec\.messageKey\)$/,
  /^t\(messageKey\)$/,
  /^t\(props\.loading \? RISK_INDICATOR_LABELS\.loading : 'No third-party risk data'\)$/,
  /^t\(statusKey\[/,
  /^t\(WALLET_LAUNCH_GUIDANCE\[/,
];

const REQUIRED_DYNAMIC_KEYS = [
  'Low risk',
  'Attention',
  'High risk',
  'Unchecked',
  'Checking',
  'Submitted',
  'Success',
  'Failed',
  'Submitting',
  'Install MetaMask, or open this site in the MetaMask mobile browser.',
  'Open this site in the TokenPocket / TP Wallet DApp browser.',
  'Open this site in OKX Wallet extension or OKX App Web3 browser.',
  'Open this site in Binance App Web3 Wallet / DApp browser.',
  'Open this site in the Gate Wallet Web3 browser.',
  'Open this site in an EVM-compatible wallet browser.',
];

function walkFiles(dir, out = []) {
  for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, item.name);
    if (item.isDirectory()) {
      walkFiles(fullPath, out);
    } else if (/\.(ts|tsx)$/.test(item.name)) {
      out.push(fullPath);
    }
  }
  return out;
}

function loadLocale(file, exportName) {
  const source = fs.readFileSync(file, 'utf8');
  const output = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
    },
  }).outputText;
  const context = { exports: {}, require: () => ({}) };
  vm.runInNewContext(output, context, { filename: file });
  return context.exports[exportName];
}

function loadLocaleModules(modules) {
  const messages = {};
  const duplicateConflicts = [];
  for (const [moduleName, file, exportName] of modules) {
    const moduleMessages = loadLocale(file, exportName);
    for (const [key, value] of Object.entries(moduleMessages)) {
      if (key in messages && messages[key] !== value) duplicateConflicts.push(`${moduleName}:${key}`);
      messages[key] = value;
    }
  }
  return { messages, duplicateConflicts };
}

function sourceText(node, sourceFile, source) {
  return source.slice(node.getStart(sourceFile), node.getEnd()).replace(/\s+/g, ' ');
}

function collectSourceKeys() {
  const literalKeys = new Set();
  const sourceStrings = new Set();
  const dynamicCalls = [];

  for (const file of walkFiles(SRC_DIR)) {
    if (file.includes(`${path.sep}shared${path.sep}i18n${path.sep}locales${path.sep}`)) continue;

    const source = fs.readFileSync(file, 'utf8');
    const sourceFile = ts.createSourceFile(
      file,
      source,
      ts.ScriptTarget.Latest,
      true,
      file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    );

    function visit(node) {
      if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
        sourceStrings.add(node.text);
      }

      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 't') {
        const [firstArg] = node.arguments;
        if (firstArg && (ts.isStringLiteral(firstArg) || ts.isNoSubstitutionTemplateLiteral(firstArg))) {
          literalKeys.add(firstArg.text);
        } else {
          dynamicCalls.push({
            file: path.relative(ROOT, file),
            call: sourceText(node, sourceFile, source),
          });
        }
      }

      ts.forEachChild(node, visit);
    }

    visit(sourceFile);
  }

  const dynamicKeyPattern = /\b(?:labelKey|descriptionKey|messageKey):\s*'([^']+)'/g;
  for (const file of walkFiles(SRC_DIR)) {
    const source = fs.readFileSync(file, 'utf8');
    for (const match of source.matchAll(dynamicKeyPattern)) {
      literalKeys.add(match[1]);
      sourceStrings.add(match[1]);
    }
  }

  for (const key of REQUIRED_DYNAMIC_KEYS) {
    literalKeys.add(key);
    sourceStrings.add(key);
  }

  return { literalKeys, sourceStrings, dynamicCalls };
}

const { literalKeys, sourceStrings, dynamicCalls } = collectSourceKeys();
const failures = [];

for (const { file, call } of dynamicCalls) {
  if (!ALLOWED_DYNAMIC_CALLS.some((pattern) => pattern.test(call))) {
    failures.push(`Unexpected dynamic i18n call in ${file}: ${call}`);
  }
}

for (const [locale, files] of Object.entries(LOCALE_FILES)) {
  const { messages, duplicateConflicts } = loadLocaleModules(files);
  const messageKeys = new Set(Object.keys(messages));

  for (const duplicateKey of duplicateConflicts) {
    failures.push(`${locale} has conflicting duplicate module translation key: ${duplicateKey}`);
  }

  for (const key of literalKeys) {
    if (!messageKeys.has(key)) failures.push(`${locale} missing translation for: ${key}`);
  }

  for (const [key, value] of Object.entries(messages)) {
    if (!sourceStrings.has(key)) failures.push(`${locale} has stale translation key: ${key}`);
    if (typeof value !== 'string' || value.length === 0) failures.push(`${locale} has empty translation for: ${key}`);
  }
}

if (failures.length) {
  console.error(failures.join('\n'));
  process.exit(1);
}

console.log(`i18n key check passed (${literalKeys.size} required keys)`);
