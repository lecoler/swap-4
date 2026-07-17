import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import {
  createPublicClient,
  decodeFunctionResult,
  encodeFunctionData,
  formatUnits,
  getAddress,
  http,
  isAddress,
  parseUnits,
} from 'viem';
import { bsc } from 'viem/chains';
import {
  ALL_SOURCES,
  CHAIN_ID,
  CHAIN_NAME,
  COMMON_TOKENS,
  CONTROL_CHROME_SOURCES,
  DEFAULT_RPC_URL,
  DEFAULT_SLIPPAGE_BPS,
  ROUTEFI_PROTOCOL_LABELS,
  ROUTEFI_QUOTE_ENGINE,
  ROUTEFI_VENUE_LABELS,
  SOURCE_LABELS,
  USER_PROVIDED_TARGET_TOKEN_ADDRESSES,
  ZERO_ADDRESS,
} from './config.mjs';

const PROJECT_ROOT = process.cwd();
const DEFAULT_OUTPUT_ROOT = path.join(PROJECT_ROOT, '.tmp', 'quote-comparison');
const PROJECT_COMMON_TOKENS_FILE = path.join(
  PROJECT_ROOT,
  'src',
  'ecosystems',
  'evm',
  'domains',
  'tokens',
  'common-tokens.ts',
);
const PROJECT_ROUTEFI_CONFIG_FILE = path.join(
  PROJECT_ROOT,
  'src',
  'ecosystems',
  'evm',
  'domains',
  'routefi',
  'onchain',
  'config.ts',
);
const EIP1967_IMPLEMENTATION_SLOT =
  '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc';
const SCHEMA_VERSION = 1;
const TARGET_EXACT_INPUT_AMOUNT = '1';

const quoteParamsComponents = [
  { name: 'tokenIn', type: 'address' },
  { name: 'tokenOut', type: 'address' },
  { name: 'amountIn', type: 'uint256' },
  { name: 'amountOut', type: 'uint256' },
  { name: 'feeMode', type: 'uint8' },
];

const legComponents = [
  { name: 'protocolType', type: 'uint8' },
  { name: 'venueKey', type: 'bytes32' },
  { name: 'adapter', type: 'address' },
  { name: 'tokenIn', type: 'address' },
  { name: 'tokenOut', type: 'address' },
  { name: 'pool', type: 'address' },
  { name: 'fee', type: 'uint24' },
  { name: 'adapterData', type: 'bytes' },
  { name: 'poolHops', type: 'uint8' },
];

const routeComponents = [
  { name: 'legs', type: 'tuple[]', components: legComponents },
  { name: 'poolHopCount', type: 'uint8' },
  { name: 'routeHash', type: 'bytes32' },
];

const quoteResultComponents = [
  { name: 'ok', type: 'bool' },
  { name: 'route', type: 'tuple', components: routeComponents },
  { name: 'amountIn', type: 'uint256' },
  { name: 'amountOut', type: 'uint256' },
  { name: 'amountOutMin', type: 'uint256' },
  { name: 'requiredAmountIn', type: 'uint256' },
  { name: 'maxAmountIn', type: 'uint256' },
  { name: 'feeAmount', type: 'uint256' },
  { name: 'feeToken', type: 'address' },
  { name: 'candidateCount', type: 'uint256' },
  { name: 'failedCandidateCount', type: 'uint256' },
  { name: 'reason', type: 'bytes32' },
];

const quoteEngineAbi = [
  {
    type: 'function',
    name: 'quoteBestExactInput',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'params', type: 'tuple', components: quoteParamsComponents },
      { name: 'slippageBps', type: 'uint16' },
    ],
    outputs: [{ name: 'result', type: 'tuple', components: quoteResultComponents }],
  },
];

const erc20MetadataAbi = [
  { type: 'function', name: 'symbol', stateMutability: 'view', inputs: [], outputs: [{ type: 'string' }] },
  { type: 'function', name: 'name', stateMutability: 'view', inputs: [], outputs: [{ type: 'string' }] },
  { type: 'function', name: 'decimals', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint8' }] },
];

function parseCliArgs(argv) {
  const command = argv[2] ?? 'prepare';
  const options = {};
  for (let index = 3; index < argv.length; index += 1) {
    const key = argv[index];
    if (!key.startsWith('--')) throw new Error(`Unexpected argument: ${key}`);
    const value = argv[index + 1];
    if (!value || value.startsWith('--')) throw new Error(`Missing value for ${key}`);
    options[key.slice(2)] = value;
    index += 1;
  }
  return { command, options };
}

function createRunId() {
  return new Date().toISOString().replaceAll(':', '-').replaceAll('.', '-');
}

function splitOption(value, fallback) {
  return value ? value.split(/[\s,]+/).map((item) => item.trim()).filter(Boolean) : fallback;
}

function jsonReplacer(_key, value) {
  return typeof value === 'bigint' ? value.toString() : value;
}

async function writeJson(filePath, value) {
  await writeFile(filePath, `${JSON.stringify(value, jsonReplacer, 2)}\n`, 'utf8');
}

function errorMessage(error) {
  if (error && typeof error === 'object') {
    if ('shortMessage' in error && typeof error.shortMessage === 'string') return error.shortMessage;
    if ('message' in error && typeof error.message === 'string') return error.message;
  }
  return String(error);
}

function decodeBytes32Text(reason) {
  if (!reason || reason === '0x' || /^0x0+$/i.test(reason)) return undefined;
  const bytes = reason.slice(2).match(/.{1,2}/g) ?? [];
  const chars = [];
  for (const byte of bytes) {
    if (byte === '00') break;
    const code = Number.parseInt(byte, 16);
    if (code < 32 || code > 126) return undefined;
    chars.push(String.fromCharCode(code));
  }
  return chars.join('').trim() || undefined;
}

function addressFromStorageWord(word) {
  if (!word || /^0x0+$/i.test(word)) return undefined;
  const candidate = `0x${word.slice(-40)}`;
  return isAddress(candidate) ? getAddress(candidate) : undefined;
}

async function assertProjectSourcesAreCurrent() {
  const [commonTokensSource, routeFiConfigSource] = await Promise.all([
    readFile(PROJECT_COMMON_TOKENS_FILE, 'utf8'),
    readFile(PROJECT_ROUTEFI_CONFIG_FILE, 'utf8'),
  ]);
  for (const token of COMMON_TOKENS) {
    if (token.address === ZERO_ADDRESS) continue;
    if (!commonTokensSource.toLowerCase().includes(token.address.toLowerCase())) {
      throw new Error(`Common token ${token.symbol} no longer matches common-tokens.ts`);
    }
  }
  if (!routeFiConfigSource.toLowerCase().includes(ROUTEFI_QUOTE_ENGINE.toLowerCase())) {
    throw new Error('RouteFi QuoteEngine no longer matches the project config');
  }
}

async function mapLimit(items, limit, mapper) {
  const results = new Array(items.length);
  let nextIndex = 0;
  async function worker() {
    while (nextIndex < items.length) {
      const currentIndex = nextIndex;
      nextIndex += 1;
      results[currentIndex] = await mapper(items[currentIndex], currentIndex);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
  return results;
}

async function readTargetMetadata(client, userProvided, blockNumber, targetIndex) {
  if (!isAddress(userProvided)) {
    return {
      targetIndex,
      userProvided,
      valid: false,
      failure: 'INVALID_ADDRESS',
    };
  }
  const checksum = getAddress(userProvided);
  const [code, symbol, name, decimals, implementationWord] = await Promise.all([
    client.getCode({ address: checksum, blockNumber }),
    client
      .readContract({ address: checksum, abi: erc20MetadataAbi, functionName: 'symbol', blockNumber })
      .catch(() => undefined),
    client
      .readContract({ address: checksum, abi: erc20MetadataAbi, functionName: 'name', blockNumber })
      .catch(() => undefined),
    client
      .readContract({ address: checksum, abi: erc20MetadataAbi, functionName: 'decimals', blockNumber })
      .catch(() => undefined),
    client.getStorageAt({ address: checksum, slot: EIP1967_IMPLEMENTATION_SLOT, blockNumber }).catch(() => undefined),
  ]);
  const hasCode = Boolean(code && code !== '0x');
  const implementation = addressFromStorageWord(implementationWord);
  const implementationCode = implementation
    ? await client.getCode({ address: implementation, blockNumber }).catch(() => undefined)
    : undefined;
  const metadataComplete = typeof symbol === 'string' && typeof decimals === 'number';
  return {
    targetIndex,
    userProvided,
    checksum,
    explorerUrl: `https://bscscan.com/address/${checksum}`,
    valid: hasCode && metadataComplete,
    hasCode,
    codeBytes: code ? (code.length - 2) / 2 : 0,
    symbol,
    name,
    decimals,
    proxy: implementation
      ? {
          kind: 'EIP-1967',
          implementation,
          implementationExplorerUrl: `https://bscscan.com/address/${implementation}`,
          implementationHasCode: Boolean(implementationCode && implementationCode !== '0x'),
        }
      : undefined,
    failure: !hasCode ? 'EMPTY_RUNTIME_CODE' : metadataComplete ? undefined : 'ERC20_METADATA_UNAVAILABLE',
  };
}

function buildCases(targets, selectedCommonSymbols, directions) {
  const commonTokens = COMMON_TOKENS.filter((token) => selectedCommonSymbols.includes(token.symbol));
  if (commonTokens.length !== selectedCommonSymbols.length) {
    const known = new Set(commonTokens.map((token) => token.symbol));
    const unknown = selectedCommonSymbols.filter((symbol) => !known.has(symbol));
    throw new Error(`Unknown common token symbols: ${unknown.join(', ')}`);
  }
  const cases = [];
  for (const target of targets) {
    if (!target.valid) continue;
    for (const common of commonTokens) {
      if (directions.includes('buy')) {
        cases.push({
          id: `t${String(target.targetIndex + 1).padStart(2, '0')}-${common.symbol.toLowerCase()}-buy`,
          direction: 'buy',
          targetIndex: target.targetIndex,
          targetAddress: target.checksum,
          input: { ...common, amount: common.exactInputAmount },
          output: {
            symbol: target.symbol,
            name: target.name,
            address: target.checksum,
            decimals: target.decimals,
          },
        });
      }
      if (directions.includes('sell')) {
        cases.push({
          id: `t${String(target.targetIndex + 1).padStart(2, '0')}-${common.symbol.toLowerCase()}-sell`,
          direction: 'sell',
          targetIndex: target.targetIndex,
          targetAddress: target.checksum,
          input: {
            symbol: target.symbol,
            name: target.name,
            address: target.checksum,
            decimals: target.decimals,
            amount: TARGET_EXACT_INPUT_AMOUNT,
          },
          output: { ...common },
        });
      }
    }
  }
  return cases;
}

function normalizeRouteLeg(leg, index) {
  const venueKey = String(leg.venueKey).toLowerCase();
  const protocolType = Number(leg.protocolType);
  return {
    index,
    protocolType,
    venueKey,
    venue: ROUTEFI_VENUE_LABELS.get(venueKey) ?? ROUTEFI_PROTOCOL_LABELS.get(protocolType) ?? `Protocol #${protocolType}`,
    tokenIn: leg.tokenIn,
    tokenOut: leg.tokenOut,
    pool: leg.pool,
    fee: Number(leg.fee),
    poolHops: Number(leg.poolHops),
  };
}

function classifyRouteFiFailure(result) {
  const candidateCount = Number(result.candidateCount);
  const failedCandidateCount = Number(result.failedCandidateCount);
  const decodedReason = decodeBytes32Text(result.reason);
  if (candidateCount === 0) {
    return {
      category: 'NO_CANDIDATE_ROUTE',
      summary: 'QuoteEngine 未发现候选路线；优先检查 RouteFi venue、pool 注册和 common-token 路径覆盖。',
      reason: decodedReason,
    };
  }
  if (failedCandidateCount >= candidateCount) {
    return {
      category: 'ALL_CANDIDATES_FAILED',
      summary: 'QuoteEngine 找到候选，但候选全部失败；优先检查 adapter、quoter、hook、池状态或代币行为。',
      reason: decodedReason,
    };
  }
  if (result.amountOut === 0n) {
    return {
      category: 'ZERO_AMOUNT_OUT',
      summary: 'QuoteEngine 返回零输出；可能是流动性过低、金额过小或报价模块拒绝该路径。',
      reason: decodedReason,
    };
  }
  return {
    category: 'QUOTE_REJECTED',
    summary: 'QuoteEngine 拒绝报价；结合 reason 和候选统计进一步检查。',
    reason: decodedReason,
  };
}

async function quoteRouteFi(client, testCase, blockNumber) {
  const amountIn = parseUnits(testCase.input.amount, testCase.input.decimals);
  const params = {
    tokenIn: testCase.input.address,
    tokenOut: testCase.output.address,
    amountIn,
    amountOut: 0n,
    feeMode: testCase.direction === 'buy' ? 0 : 1,
  };
  try {
    const { data } = await client.call({
      to: ROUTEFI_QUOTE_ENGINE,
      data: encodeFunctionData({
        abi: quoteEngineAbi,
        functionName: 'quoteBestExactInput',
        args: [params, DEFAULT_SLIPPAGE_BPS],
      }),
      blockNumber,
    });
    if (!data) throw new Error('RouteFi eth_call returned no data');
    const result = decodeFunctionResult({
      abi: quoteEngineAbi,
      functionName: 'quoteBestExactInput',
      data,
    });
    const route = [...(result.route?.legs ?? [])].map(normalizeRouteLeg);
    if (!result.ok || result.amountOut === 0n || route.length === 0) {
      return {
        caseId: testCase.id,
        source: 'routefi',
        status: 'failed',
        candidateCount: result.candidateCount.toString(),
        failedCandidateCount: result.failedCandidateCount.toString(),
        rawReason: result.reason,
        failure: classifyRouteFiFailure(result),
        route,
      };
    }
    return {
      caseId: testCase.id,
      source: 'routefi',
      status: 'success',
      amountOutRaw: result.amountOut.toString(),
      amountOut: formatUnits(result.amountOut, testCase.output.decimals),
      amountOutMinRaw: result.amountOutMin.toString(),
      amountOutMin: formatUnits(result.amountOutMin, testCase.output.decimals),
      candidateCount: result.candidateCount.toString(),
      failedCandidateCount: result.failedCandidateCount.toString(),
      routeHash: result.route?.routeHash,
      route,
      routeDisplay: route.map((leg) => leg.venue).join(' -> '),
    };
  } catch (error) {
    return {
      caseId: testCase.id,
      source: 'routefi',
      status: 'failed',
      failure: {
        category: 'ETH_CALL_ERROR',
        summary: 'RouteFi eth_call 失败；检查 RPC、合约 revert、gas 上限或底层 adapter 调用。',
        reason: errorMessage(error),
      },
      route: [],
    };
  }
}

function createBrowserResultsTemplate(cases) {
  return {
    schemaVersion: SCHEMA_VERSION,
    instructions: 'Control Chrome 为四个来源填写 status、amountOut、route、capturedAt、note；不要改 caseId/source。',
    results: cases.flatMap((testCase) =>
      CONTROL_CHROME_SOURCES.map((source) => ({
        caseId: testCase.id,
        source,
        status: 'pending',
        amountOut: null,
        route: null,
        capturedAt: null,
        note: null,
      })),
    ),
  };
}

async function prepare(options) {
  await assertProjectSourcesAreCurrent();
  const selectedCommonSymbols = splitOption(options.common, COMMON_TOKENS.map((token) => token.symbol));
  const directions = splitOption(options.directions, ['buy', 'sell']);
  if (directions.some((direction) => !['buy', 'sell'].includes(direction))) {
    throw new Error('Directions must be buy, sell, or buy,sell');
  }
  const runId = options['run-id'] ?? createRunId();
  const outputRoot = options.output ? path.resolve(options.output) : DEFAULT_OUTPUT_ROOT;
  const runDir = path.join(outputRoot, runId);
  await mkdir(runDir, { recursive: true });
  const client = createPublicClient({
    chain: bsc,
    batch: false,
    transport: http(process.env.BSC_RPC_URL || DEFAULT_RPC_URL),
  });
  const blockNumber = await client.getBlockNumber();
  const targets = await mapLimit(
    USER_PROVIDED_TARGET_TOKEN_ADDRESSES,
    4,
    (address, index) => readTargetMetadata(client, address, blockNumber, index),
  );
  const invalidTargets = targets.filter((target) => !target.valid);
  if (invalidTargets.length > 0) {
    await writeJson(path.join(runDir, 'address-validation.json'), {
      chainId: CHAIN_ID,
      blockNumber,
      targets,
    });
    throw new Error(`Target validation failed: ${invalidTargets.map((target) => target.userProvided).join(', ')}`);
  }
  const cases = buildCases(targets, selectedCommonSymbols, directions);
  const manifest = {
    schemaVersion: SCHEMA_VERSION,
    runId,
    createdAt: new Date().toISOString(),
    chainId: CHAIN_ID,
    chainName: CHAIN_NAME,
    validationBlockNumber: blockNumber.toString(),
    slippageBps: DEFAULT_SLIPPAGE_BPS,
    routeFiQuoteEngine: ROUTEFI_QUOTE_ENGINE,
    selectedCommonSymbols,
    directions,
    sourceOrder: ALL_SOURCES,
    targets,
    cases,
  };
  await Promise.all([
    writeJson(path.join(runDir, 'manifest.json'), manifest),
    writeJson(path.join(runDir, 'browser-results.json'), createBrowserResultsTemplate(cases)),
  ]);
  process.stdout.write(
    `${JSON.stringify(
      {
        runDir,
        caseCount: cases.length,
        controlChromeResultCount: cases.length * CONTROL_CHROME_SOURCES.length,
        next: `Fill ${path.join(runDir, 'browser-results.json')} with Control Chrome. If RouteFi has failures, run diagnose; then run report.`,
      },
      null,
      2,
    )}\n`,
  );
}

function decimalToRaw(value, decimals) {
  if (typeof value !== 'string' || !/^\d+(?:\.\d+)?$/.test(value)) {
    throw new Error(`Invalid decimal amount: ${value}`);
  }
  return parseUnits(value, decimals);
}

function routeText(result) {
  if (typeof result.routeDisplay === 'string' && result.routeDisplay) return result.routeDisplay;
  if (typeof result.route === 'string' && result.route) return result.route;
  if (Array.isArray(result.route)) {
    return result.route.map((leg) => leg.venue ?? leg.protocol ?? leg.name).filter(Boolean).join(' -> ');
  }
  return '--';
}

function analyzeRouteFiFailure(routeFiResult, peerResults, diagnostic) {
  if (!routeFiResult || routeFiResult.status === 'pending') return '待 Control Chrome 采集';
  if (routeFiResult.status === 'success') return '页面可询价';
  const visibleFailure = routeFiResult.note ? `页面提示：${routeFiResult.note}。` : 'RouteFi 页面未得到报价。';
  if (diagnostic?.status === 'success') {
    return `${visibleFailure} 同期只读诊断 eth_call 成功，优先检查页面选币、输入状态、报价刷新或展示逻辑；诊断数量不参与排名。`;
  }
  const base = diagnostic?.failure?.summary
    ? `${visibleFailure} ${diagnostic.failure.summary}`
    : `${visibleFailure} 尚无 RouteFi 只读诊断。`;
  if (peerResults.some((result) => result.status === 'pending')) {
    return `${base} 其他三个 Swap 尚待采集，暂不判断是流动性还是 RouteFi 覆盖问题。`;
  }
  const successfulPeers = peerResults.filter((result) => result.status === 'success');
  if (successfulPeers.length === 0) return `${base} 其他三个 Swap 也没有成功报价，优先检查链、币对和公开流动性。`;
  const peerRoutes = successfulPeers.map(routeText).join(' | ');
  if (/v4|infinity/i.test(peerRoutes) && diagnostic?.failure?.category === 'NO_CANDIDATE_ROUTE') {
    return `${base} 其他 Swap 的成功路径包含 V4/Infinity，优先检查 RouteFi 对应 venue、pool 或 hook 注册。`;
  }
  if (diagnostic?.failure?.category === 'ALL_CANDIDATES_FAILED') {
    return `${base} 其他 Swap 可报价，优先对照其路径检查 RouteFi adapter/quoter 与该池或代币行为的兼容性。`;
  }
  return `${base} 其他 Swap 可报价，优先检查 RouteFi 池注册覆盖和候选筛选。`;
}

function markdownEscape(value) {
  return String(value ?? '--').replaceAll('|', '\\|').replaceAll('\n', ' ');
}

async function report(options) {
  if (!options['run-dir']) throw new Error('report requires --run-dir <path>');
  const runDir = path.resolve(options['run-dir']);
  const [manifest, browserFile, diagnosticFile] = await Promise.all([
    readFile(path.join(runDir, 'manifest.json'), 'utf8').then(JSON.parse),
    readFile(path.join(runDir, 'browser-results.json'), 'utf8').then(JSON.parse),
    readFile(path.join(runDir, 'routefi-diagnostics.json'), 'utf8')
      .then(JSON.parse)
      .catch((error) => {
        if (error?.code === 'ENOENT') return { results: [] };
        throw error;
      }),
  ]);
  const caseById = new Map(manifest.cases.map((testCase) => [testCase.id, testCase]));
  const allResults = browserFile.results;
  const rows = [];
  for (const testCase of manifest.cases) {
    const results = ALL_SOURCES.map((source) =>
      allResults.find((result) => result.caseId === testCase.id && result.source === source),
    ).filter(Boolean);
    const comparable = results
      .filter((result) => result.status === 'success')
      .map((result) => ({
        ...result,
        comparableAmountOutRaw: decimalToRaw(result.amountOut, testCase.output.decimals),
      }));
    const bestAmount = comparable.reduce(
      (best, result) => (result.comparableAmountOutRaw > best ? result.comparableAmountOutRaw : best),
      0n,
    );
    const comparisonComplete =
      results.length === ALL_SOURCES.length && results.every((result) => result.status !== 'pending');
    const winners = comparisonComplete
      ? comparable
          .filter((result) => result.comparableAmountOutRaw === bestAmount && bestAmount > 0n)
          .map((result) => SOURCE_LABELS[result.source])
      : [];
    const routeFiResult = results.find((result) => result.source === 'routefi');
    const peerResults = results.filter((result) => result.source !== 'routefi');
    const diagnostic = diagnosticFile.results.find((result) => result.caseId === testCase.id);
    rows.push({
      caseId: testCase.id,
      pair: `${testCase.input.symbol} -> ${testCase.output.symbol}`,
      inputAmount: testCase.input.amount,
      outputSymbol: testCase.output.symbol,
      results,
      winners,
      comparisonComplete,
      routeFiAnalysis: analyzeRouteFiFailure(routeFiResult, peerResults, diagnostic),
    });
  }
  const lines = [
    '# 四源询价对比报告',
    '',
    `- Run: \`${manifest.runId}\``,
    `- Chain: ${manifest.chainName} (${manifest.chainId})`,
    `- Address validation block: ${manifest.validationBlockNumber}`,
    `- Generated: ${new Date().toISOString()}`,
    '',
    '| Case | 输入 | RouteFi 数量 / 路径 | PancakeSwap 数量 / 路径 | Uniswap 数量 / 路径 | LVSwap 数量 / 路径 | 最优 | RouteFi 结论 |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
  ];
  for (const row of rows) {
    const sourceCell = (source) => {
      const result = row.results.find((item) => item.source === source);
      if (!result || result.status === 'pending') return '待采集';
      if (result.status !== 'success') return `失败：${result.failure?.reason ?? result.note ?? result.failure?.category ?? '无报价'}`;
      return `${result.amountOut} ${row.outputSymbol} / ${routeText(result)}`;
    };
    lines.push(
      `| ${markdownEscape(row.caseId)} | ${markdownEscape(`${row.inputAmount} ${row.pair}`)} | ${markdownEscape(sourceCell('routefi'))} | ${markdownEscape(sourceCell('pancakeswap'))} | ${markdownEscape(sourceCell('uniswap'))} | ${markdownEscape(sourceCell('lvswap'))} | ${markdownEscape(row.comparisonComplete ? row.winners.join(', ') || '--' : '待采集')} | ${markdownEscape(row.routeFiAnalysis)} |`,
    );
  }
  lines.push('');
  await Promise.all([
    writeJson(path.join(runDir, 'comparison-report.json'), {
      schemaVersion: SCHEMA_VERSION,
      runId: manifest.runId,
      generatedAt: new Date().toISOString(),
      rows,
    }),
    writeFile(path.join(runDir, 'comparison-report.md'), `${lines.join('\n')}\n`, 'utf8'),
  ]);
  const pendingCount = browserFile.results.filter((result) => result.status === 'pending').length;
  process.stdout.write(
    `${JSON.stringify(
      {
        runDir,
        report: path.join(runDir, 'comparison-report.md'),
        caseCount: caseById.size,
        pendingBrowserResults: pendingCount,
      },
      null,
      2,
    )}\n`,
  );
}

async function diagnose(options) {
  if (!options['run-dir']) throw new Error('diagnose requires --run-dir <path>');
  await assertProjectSourcesAreCurrent();
  const runDir = path.resolve(options['run-dir']);
  const [manifest, browserFile] = await Promise.all([
    readFile(path.join(runDir, 'manifest.json'), 'utf8').then(JSON.parse),
    readFile(path.join(runDir, 'browser-results.json'), 'utf8').then(JSON.parse),
  ]);
  const failedRouteFiCaseIds = new Set(
    browserFile.results
      .filter((result) => result.source === 'routefi' && result.status === 'failed')
      .map((result) => result.caseId),
  );
  const cases = manifest.cases.filter((testCase) => failedRouteFiCaseIds.has(testCase.id));
  const client = createPublicClient({
    chain: bsc,
    batch: false,
    transport: http(process.env.BSC_RPC_URL || DEFAULT_RPC_URL),
  });
  const blockNumber = await client.getBlockNumber();
  const quoteEngineCode = await client.getCode({ address: ROUTEFI_QUOTE_ENGINE, blockNumber });
  if (!quoteEngineCode || quoteEngineCode === '0x') {
    throw new Error('RouteFi QuoteEngine has empty runtime code at the diagnostic block');
  }
  const results = await mapLimit(cases, 4, (testCase) => quoteRouteFi(client, testCase, blockNumber));
  await writeJson(path.join(runDir, 'routefi-diagnostics.json'), {
    schemaVersion: SCHEMA_VERSION,
    runId: manifest.runId,
    diagnosticOnly: true,
    excludedFromRanking: true,
    blockNumber: blockNumber.toString(),
    results,
  });
  process.stdout.write(
    `${JSON.stringify(
      {
        runDir,
        diagnosedRouteFiFailures: results.length,
        diagnostic: path.join(runDir, 'routefi-diagnostics.json'),
      },
      null,
      2,
    )}\n`,
  );
}

const { command, options } = parseCliArgs(process.argv);

if (command === 'prepare') {
  await prepare(options);
} else if (command === 'diagnose') {
  await diagnose(options);
} else if (command === 'report') {
  await report(options);
} else {
  throw new Error(`Unknown command: ${command}`);
}
