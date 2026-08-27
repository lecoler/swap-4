import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  createPublicClient,
  decodeErrorResult,
  decodeFunctionResult,
  encodeAbiParameters,
  encodeFunctionData,
  getAddress,
  http,
  keccak256,
  parseUnits,
} from 'viem';
import { bsc } from 'viem/chains';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PROJECT = path.resolve(ROOT, '..', '..', '..');
const REFERENCE = path.join(PROJECT, 'docs', 'references', 'bsc-unified-single-plan-v7', 'abis');
const QUOTE_ABI = JSON.parse(await readFile(path.join(REFERENCE, 'RouteFiBscSinglePlanQuoteFacadeV7.json'), 'utf8'));
const EXECUTOR_ABI = JSON.parse(await readFile(path.join(REFERENCE, 'RouteFiBscSinglePlanExecutorV7.json'), 'utf8'));
const CLASSIFIER_ABI = JSON.parse(await readFile(path.join(ROOT, 'artifacts', 'PoolClassifierV1.json'), 'utf8')).abi;
const LENS_ABI = JSON.parse(await readFile(path.join(ROOT, 'artifacts', 'TokenPriceLensV1.json'), 'utf8')).abi;
const SIMULATOR_ABI = JSON.parse(await readFile(path.join(ROOT, 'artifacts', 'UnifiedTaxSimulatorV1.json'), 'utf8')).abi;
const FIXTURE = JSON.parse(await readFile(path.join(ROOT, 'test', 'fixtures', 'bsc-mainnet.json'), 'utf8'));
const DEPLOYMENT = JSON.parse(await readFile(path.join(ROOT, 'deployments', 'bsc-mainnet.json'), 'utf8'));

const RPC_URL = process.env.BSC_RPC_URL ?? 'https://bsc-rpc.publicnode.com';
const client = createPublicClient({ chain: bsc, transport: http(RPC_URL, { timeout: 90_000, retryCount: 1 }) });
const ACCOUNT = getAddress('0x489988d19a52a5a2f450f057f4adec9028a70eda');
const ZERO = '0x0000000000000000000000000000000000000000';
const QUOTE = getAddress(FIXTURE.contracts.quoteFacade);
const EXECUTOR = getAddress(FIXTURE.contracts.executor);
const EXACT_OUTPUT_COMPAT_QUOTE = getAddress(FIXTURE.contracts.exactOutputCompatibilityQuoteFacade);
const EXACT_OUTPUT_COMPAT_EXECUTOR = getAddress(FIXTURE.contracts.exactOutputCompatibilityExecutor);
const WBNB = getAddress(FIXTURE.contracts.wrappedNative);
const USDT = getAddress(FIXTURE.tokens.usdt.address);
const DYNAMIC = getAddress(FIXTURE.tokens.dynamicTax.address);
const COMPLEX = getAddress(FIXTURE.tokens.ordinaryComplex.address);
const MOTHER = getAddress('0x671ECbCb89EE3F85E2199294E723D309d98C4444');
const CHILD = getAddress('0xabe8f9D58a1A84a11b7E8B2c61f08458586b3a72');
const CHILD_ROUTER = getAddress('0xc0e6EEF914d7BB0D4e6F72bc64ed69383fDb06E4');
const ATTEMPT_GAS = 30_000_000n;
const EXACT_OUTPUT_COMPAT_ATTEMPT_GAS = 8_000_000n;
const QUOTE_CALL_GAS = 120_000_000n;
const INTERNAL_ADAPTER = getAddress('0x720C2f2bB38844081B08DCFBCE70DBB3DC777323');
const INTERNAL_VENUES = {
  fourMeme: '0x1194109d37095eec9216da62c7ee832726559c50d371c709efddaba80a1cb0a8',
  openFour: '0x73400a1b8d142e50760f0154ae7cf6d3738ba0e0f7449d6f1a1e520d19c36b5b',
  flap: '0x201cecf05815d0e6dddbb4ce6128a3b982527e622bf5b026a7e1a5db3ec5e71a',
  cheese: '0x631cbfeb5774c37aa168cdcdbc162bff73e1e58d79286f9b669f7802316afa77',
};

function assert(condition, message) { if (!condition) throw new Error(message); }
assert(
  QUOTE_ABI.some((item) => item.type === 'function' && item.name === 'quoteInternalExactOutputV7'),
  'Current QuoteFacade ABI is missing quoteInternalExactOutputV7',
);
function json(_key, value) { return typeof value === 'bigint' ? value.toString() : value; }
function field(value, name, index) { return value && typeof value === 'object' && name in value ? value[name] : value?.[index]; }
function errorData(error) {
  let current = error;
  for (let depth = 0; current && depth < 8; depth += 1) {
    if (typeof current !== 'object') return undefined;
    if (typeof current.data === 'string' && /^0x[0-9a-fA-F]{8,}$/.test(current.data)) return current.data;
    current = current.cause;
  }
  return undefined;
}
function emptyRoute() { return { legs: [], poolHopCount: 0, routeHash: `0x${'0'.repeat(64)}` }; }
function emptyPlan() {
  return {
    mainRoute: emptyRoute(), feeRoute: emptyRoute(), feeAnchor: ZERO, feeSettlement: ZERO,
    sourceFeeAmount: 0n, expectedUserAmountOut: 0n, userAmountOutMin: 0n, expectedSettledFee: 0n,
    feeAmountOutMin: 0n, behaviorFlags: 0n, planHash: `0x${'0'.repeat(64)}`,
  };
}

function hashRoute(legs) {
  let legsHash = `0x${'0'.repeat(64)}`;
  let poolHopCount = 0;
  for (const leg of legs) {
    poolHopCount += Number(leg.poolHops);
    legsHash = keccak256(encodeAbiParameters([
      { type: 'bytes32' }, { type: 'uint8' }, { type: 'bytes32' }, { type: 'address' },
      { type: 'address' }, { type: 'address' }, { type: 'address' }, { type: 'uint24' },
      { type: 'bytes32' }, { type: 'uint8' },
    ], [
      legsHash, leg.protocolType, leg.venueKey, leg.adapter, leg.tokenIn, leg.tokenOut,
      leg.pool, leg.fee, keccak256(leg.adapterData), leg.poolHops,
    ]));
  }
  return {
    legs,
    poolHopCount,
    routeHash: keccak256(encodeAbiParameters(
      [{ type: 'uint8' }, { type: 'bytes32' }],
      [poolHopCount, legsHash],
    )),
  };
}

async function callQuote(functionName, args, blockNumber, quoteFacade = QUOTE) {
  const data = encodeFunctionData({ abi: QUOTE_ABI, functionName, args });
  const started = performance.now();
  const result = await client.call({ to: quoteFacade, data, gas: QUOTE_CALL_GAS, blockNumber });
  const durationMs = performance.now() - started;
  const decoded = decodeFunctionResult({ abi: QUOTE_ABI, functionName, data: result.data });
  const ok = field(decoded, 'ok', 0);
  const plan = field(decoded, 'plan', 1);
  const reason = field(decoded, 'reason', 2);
  assert(ok, `${functionName} failed: ${reason}`);
  return { plan, data, durationMs };
}

async function repeatedExactInput(name, tokenOut, amountIn, blockNumber) {
  const rows = [];
  for (const slippageBps of [0, 100, 3000]) {
    for (let run = 1; run <= 3; run += 1) {
      const request = { tokenIn: ZERO, tokenOut, amountIn, slippageBps };
      const { plan, data, durationMs } = await callQuote('quoteBestExactInputV7', [request], blockNumber);
      const quoteGas = await client.estimateGas({ account: ACCOUNT, to: QUOTE, data, blockNumber });
      rows.push({
        name,
        run,
        slippageBps,
        expectedUserAmountOut: plan.expectedUserAmountOut,
        userAmountOutMin: plan.userAmountOutMin,
        routeHash: plan.mainRoute.routeHash,
        legs: plan.mainRoute.legs.length,
        quoteGas,
        durationMs: Math.round(durationMs * 100) / 100,
      });
    }
  }
  const expected = new Set(rows.map((row) => row.expectedUserAmountOut.toString()));
  assert(expected.size === 1, `${name}: expectedUserAmountOut changed with slippage`);
  return rows;
}

async function estimateExactInputSwap(tokenOut, amountIn, blockNumber, slippageBps = 100) {
  const request = { tokenIn: ZERO, tokenOut, amountIn, slippageBps };
  const { plan } = await callQuote('quoteBestExactInputV7', [request], blockNumber);
  const data = encodeFunctionData({
    abi: EXECUTOR_ABI,
    functionName: 'swapExactInputV7',
    args: [request, plan, ACCOUNT, plan.userAmountOutMin, ATTEMPT_GAS],
  });
  const gas = await client.estimateGas({ account: ACCOUNT, to: EXECUTOR, data, value: amountIn, blockNumber });
  return { gas, slippageBps, routeHash: plan.mainRoute.routeHash, expectedUserAmountOut: plan.expectedUserAmountOut };
}

async function captureEstimate(run) {
  try {
    return { status: 'success', ...(await run()) };
  } catch (error) {
    let current = error;
    for (let depth = 0; current && depth < 8; depth += 1) {
      if (typeof current !== 'object') break;
      if (typeof current.data === 'string') {
        return { status: 'reverted', revertData: current.data, message: error.shortMessage ?? error.message };
      }
      current = current.cause;
    }
    return { status: 'failed', message: error instanceof Error ? error.message : String(error) };
  }
}

async function estimateExactOutputSwap(blockNumber) {
  const request = { tokenIn: ZERO, tokenOut: USDT, amountOut: parseUnits('1', 18), slippageBps: 100 };
  const { plan } = await callQuote('quoteBestExactOutputV7', [request], blockNumber);
  const data = encodeFunctionData({
    abi: EXECUTOR_ABI,
    functionName: 'swapExactOutputV7',
    args: [request, plan, ACCOUNT, plan.maxAmountIn, ATTEMPT_GAS],
  });
  const gas = await client.estimateGas({ account: ACCOUNT, to: EXECUTOR, data, value: plan.maxAmountIn, blockNumber });
  return { gas, requiredAmountIn: plan.requiredAmountIn, maxAmountIn: plan.maxAmountIn, routeHash: plan.executionPlan.mainRoute.routeHash };
}

async function estimateInternalExactOutput(kind, tokenOut, blockNumber) {
  const classifier = getAddress(DEPLOYMENT.contracts.PoolClassifierV1.predictedAddress);
  const classifyData = encodeFunctionData({
    abi: CLASSIFIER_ABI,
    functionName: 'classifyTokens',
    args: [[tokenOut]],
  });
  const classifyCall = await client.call({ to: classifier, data: classifyData, blockNumber });
  const [classification] = decodeFunctionResult({
    abi: CLASSIFIER_ABI,
    functionName: 'classifyTokens',
    data: classifyCall.data,
  });
  assert(Number(field(classification, 'kind', 0)) > 0, `${kind}: not classified as internal`);
  const quoteToken = getAddress(field(classification, 'quoteToken', 1));
  const settlementRouteToken = quoteToken.toLowerCase() === ZERO.toLowerCase() ? WBNB : quoteToken;
  const prefix = settlementRouteToken.toLowerCase() === WBNB.toLowerCase()
    ? []
    : (await callQuote('quoteBestExactInputV7', [{
        tokenIn: ZERO,
        tokenOut: settlementRouteToken,
        amountIn: parseUnits('0.001', 18),
        slippageBps: 100,
      }], blockNumber, EXACT_OUTPUT_COMPAT_QUOTE)).plan.mainRoute.legs;
  const adapterData = kind === 'openFour'
    ? encodeAbiParameters([{ type: 'uint256' }, { type: 'bytes' }], [0n, '0x'])
    : '0x';
  const route = hashRoute([...prefix, {
    protocolType: 7,
    venueKey: INTERNAL_VENUES[kind],
    adapter: INTERNAL_ADAPTER,
    tokenIn: settlementRouteToken,
    tokenOut,
    pool: tokenOut,
    fee: 0,
    adapterData,
    poolHops: 1,
  }]);
  const request = {
    tokenIn: ZERO,
    tokenOut,
    amountOut: parseUnits('0.000001', 18),
    slippageBps: 100,
  };
  const { plan } = await callQuote(
    'quoteInternalExactOutputV7',
    [request, route],
    blockNumber,
    EXACT_OUTPUT_COMPAT_QUOTE,
  );
  const data = encodeFunctionData({
    abi: EXECUTOR_ABI,
    functionName: 'swapExactOutputV7',
    args: [request, plan, ACCOUNT, plan.maxAmountIn, EXACT_OUTPUT_COMPAT_ATTEMPT_GAS],
  });
  const gas = await client.estimateGas({
    account: ACCOUNT,
    to: EXACT_OUTPUT_COMPAT_EXECUTOR,
    data,
    value: plan.maxAmountIn,
    blockNumber,
  });
  return {
    gas,
    requiredAmountIn: plan.requiredAmountIn,
    maxAmountIn: plan.maxAmountIn,
    routeHash: plan.executionPlan.mainRoute.routeHash,
    protocols: plan.executionPlan.mainRoute.legs.map((leg) => Number(leg.protocolType)),
  };
}

async function estimateChildExactOutput(blockNumber) {
  const request = { tokenIn: ZERO, tokenOut: CHILD, amountOut: parseUnits('1', 18), slippageBps: 3000 };
  const hints = [{ childToken: CHILD, router: CHILD_ROUTER, baseTokens: [MOTHER] }];
  const { plan } = await callQuote(
    'quoteChildExactOutputV7',
    [request, hints],
    blockNumber,
    EXACT_OUTPUT_COMPAT_QUOTE,
  );
  const data = encodeFunctionData({
    abi: EXECUTOR_ABI,
    functionName: 'swapExactOutputV7',
    args: [request, plan, ACCOUNT, plan.maxAmountIn, EXACT_OUTPUT_COMPAT_ATTEMPT_GAS],
  });
  const gas = await client.estimateGas({
    account: ACCOUNT,
    to: EXACT_OUTPUT_COMPAT_EXECUTOR,
    data,
    value: plan.maxAmountIn,
    blockNumber,
  });
  return {
    gas,
    requiredAmountIn: plan.requiredAmountIn,
    maxAmountIn: plan.maxAmountIn,
    routeHash: plan.executionPlan.mainRoute.routeHash,
  };
}

async function estimateChildSwap(blockNumber) {
  const request = { tokenIn: ZERO, tokenOut: CHILD, amountIn: parseUnits('0.001', 18), slippageBps: 3000 };
  const hints = [{ childToken: CHILD, router: CHILD_ROUTER, baseTokens: [MOTHER] }];
  const { plan } = await callQuote('quoteChildExactInputV7', [request, hints], blockNumber);
  const data = encodeFunctionData({
    abi: EXECUTOR_ABI,
    functionName: 'swapExactInputV7',
    args: [request, plan, ACCOUNT, 1n, ATTEMPT_GAS],
  });
  const gas = await client.estimateGas({ account: ACCOUNT, to: EXECUTOR, data, value: request.amountIn, blockNumber });
  return { gas, expectedUserAmountOut: plan.expectedUserAmountOut, routeHash: plan.mainRoute.routeHash };
}

async function estimatePriceLens(blockNumber) {
  const empty = { legs: [], poolHopCount: 0, routeHash: `0x${'0'.repeat(64)}` };
  const requests = [
    { kind: 0, token: DYNAMIC, cachedRoute: empty },
    { kind: 0, token: COMPLEX, cachedRoute: empty },
  ];
  const data = encodeFunctionData({ abi: LENS_ABI, functionName: 'getTokenPrices', args: [QUOTE, requests] });
  const address = getAddress(DEPLOYMENT.contracts.TokenPriceLensV1.predictedAddress);
  const started = performance.now();
  let decoded;
  let gas;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const result = await client.call({ to: address, data, gas: 125_000_000n, blockNumber });
    decoded = decodeFunctionResult({ abi: LENS_ABI, functionName: 'getTokenPrices', data: result.data });
    gas = await client.estimateGas({ account: ACCOUNT, to: address, data, blockNumber });
    if (decoded.every((entry) => Number(entry.status) === 1)) break;
  }
  const durationMs = performance.now() - started;
  return {
    gas,
    durationMs: Math.round(durationMs * 100) / 100,
    results: decoded.map((entry) => ({
      status: Number(entry.status),
      source: Number(entry.source),
      priceUsdMantissa: entry.priceUsdMantissa,
      priceUsdExponent10: Number(entry.priceUsdExponent10),
      routeOrigin: Number(entry.routeOrigin),
      routeHash: entry.discoveredPlan.mainRoute.routeHash,
    })),
  };
}

async function simulateNativeInputPathTax(tokenOut, blockNumber) {
  const request = { tokenIn: ZERO, tokenOut, amountIn: parseUnits('0.001', 18), slippageBps: 100 };
  const { plan } = await callQuote('quoteBestExactInputV7', [request], blockNumber);
  const data = encodeFunctionData({
    abi: SIMULATOR_ABI,
    functionName: 'simulatePathTax',
    args: [{
      quoteFacade: QUOTE,
      executor: EXECUTOR,
      tokenIn: WBNB,
      tokenOut,
      slippageBps: 100,
      fundingMode: 0,
      fundingSeedPlan: emptyPlan(),
      fundingHints: [],
      pathSeedPlan: plan,
      attemptGasLimit: ATTEMPT_GAS,
    }],
  });
  const address = getAddress(DEPLOYMENT.contracts.UnifiedTaxSimulatorV1.predictedAddress);
  try {
    await client.call({ account: ACCOUNT, to: address, data, gas: QUOTE_CALL_GAS, blockNumber });
    throw new Error('Simulator did not revert with PathTaxSimulationResult');
  } catch (error) {
    const encoded = errorData(error);
    assert(encoded, 'Simulator revert data missing');
    const decoded = decodeErrorResult({ abi: SIMULATOR_ABI, data: encoded });
    assert(decoded.errorName === 'PathTaxSimulationResult', `Simulator returned ${decoded.errorName}`);
    const args = decoded.args;
    return {
      expectedUserAmountOut: args[0],
      actualUserAmountOut: args[1],
      uncoveredPathTaxBps: args[2],
      actualAmountInA: args[3],
      fundingRouteHash: args[4],
      pathRouteHash: args[5],
    };
  }
}

async function main() {
  const blockNumber = await client.getBlockNumber();
  const samples = [];
  for (const [name, token] of [['BNB→USDT', USDT], ['BNB→dynamicTax', DYNAMIC], ['BNB→ordinaryComplex', COMPLEX]]) {
    samples.push(...await repeatedExactInput(name, token, parseUnits('0.001', 18), blockNumber));
  }
  const finalEstimateGas = {
    bnbToUsdt: await captureEstimate(() => estimateExactInputSwap(USDT, parseUnits('0.001', 18), blockNumber)),
    bnbToDynamicTaxAtOnePercent: await captureEstimate(() => estimateExactInputSwap(DYNAMIC, parseUnits('0.001', 18), blockNumber)),
    bnbToDynamicTaxAtThirtyPercent: await captureEstimate(() => estimateExactInputSwap(DYNAMIC, parseUnits('0.001', 18), blockNumber, 3000)),
    bnbToOrdinaryComplex: await captureEstimate(() => estimateExactInputSwap(COMPLEX, parseUnits('0.001', 18), blockNumber)),
    bnbToUsdtExactOutput: await captureEstimate(() => estimateExactOutputSwap(blockNumber)),
    bnbToChild: await captureEstimate(() => estimateChildSwap(blockNumber)),
    bnbToChildExactOutput: await captureEstimate(() => estimateChildExactOutput(blockNumber)),
  };
  const internalExactOutput = Object.fromEntries(await Promise.all(
    ['fourMeme', 'openFour', 'flap', 'cheese'].map(async (kind) => [
      kind,
      await captureEstimate(() => estimateInternalExactOutput(
        kind,
        getAddress(FIXTURE.tokens[kind].address),
        blockNumber,
      )),
    ]),
  ));
  const tokenPriceLens = await estimatePriceLens(blockNumber);
  const nativeInputPathTax = await simulateNativeInputPathTax(COMPLEX, blockNumber);
  assert(finalEstimateGas.bnbToUsdt.status === 'success', 'BNB→USDT final estimateGas must succeed');
  assert(finalEstimateGas.bnbToDynamicTaxAtThirtyPercent.status === 'success', 'dynamic-tax 30% protected final estimateGas must succeed');
  assert(finalEstimateGas.bnbToUsdtExactOutput.status === 'success', 'BNB→USDT exact-output estimateGas must succeed');
  assert(
    finalEstimateGas.bnbToChildExactOutput.status === 'success',
    `BNB→child exact-output compatibility estimateGas must succeed: ${JSON.stringify(finalEstimateGas.bnbToChildExactOutput, json)}`,
  );
  assert(
    Object.values(internalExactOutput).every((result) => result.status === 'success'),
    `All four internal Exact Output estimates must succeed: ${JSON.stringify(internalExactOutput, json)}`,
  );
  const report = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    chainId: 56,
    blockNumber,
    rpcUrl: RPC_URL,
    account: ACCOUNT,
    deploymentLanes: {
      primary: { quoteFacade: QUOTE, executor: EXECUTOR, attemptGasLimit: ATTEMPT_GAS },
      exactOutputCompatibility: {
        quoteFacade: EXACT_OUTPUT_COMPAT_QUOTE,
        executor: EXACT_OUTPUT_COMPAT_EXECUTOR,
        attemptGasLimit: EXACT_OUTPUT_COMPAT_ATTEMPT_GAS,
      },
    },
    samples,
    finalEstimateGas,
    internalExactOutput,
    tokenPriceLens,
    tokenPriceLensAllSamplesAvailable: tokenPriceLens.results.every((entry) => entry.status === 1),
    nativeInputPathTax,
    knownBlockers: [{
      id: 'V7_CHILD_EXECUTION',
      fixture: 'BNB→ZUZU',
      status: finalEstimateGas.bnbToChild.status === 'success' ? 'resolved' : 'awaiting-contract-fix',
      evidence: finalEstimateGas.bnbToChild,
    }],
  };
  process.stdout.write(`${JSON.stringify({ ok: true, ...report }, json, 2)}\n`);
}

main().catch((error) => {
  console.error('[validate-bsc-unified-v7-integration] failed');
  console.error(error);
  process.exit(1);
});
