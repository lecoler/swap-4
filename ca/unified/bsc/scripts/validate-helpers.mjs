import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  createPublicClient,
  decodeErrorResult,
  decodeFunctionResult,
  encodeFunctionData,
  getAddress,
  http,
  isAddress,
  zeroAddress,
  zeroHash,
} from 'viem';
import { bsc } from 'viem/chains';

import { compileHelpers } from './compile-helpers.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEPLOYED = process.argv.includes('--deployed') || process.argv.includes('--funded');
const REQUIRE_FUNDED = process.argv.includes('--funded');
const FIXTURE = JSON.parse(await readFile(path.join(ROOT, 'test', 'fixtures', 'bsc-mainnet.json'), 'utf8'));
const QUOTE_ABI = JSON.parse(await readFile(
  path.resolve(ROOT, '..', '..', '..', 'docs', 'trading', 'unified', 'references', 'bsc-single-plan-v7', 'abis', 'RouteFiBscSinglePlanQuoteFacadeV7.json'),
  'utf8',
));
const RPC_URLS = ['https://bsc-dataseed.binance.org', 'https://bsc-rpc.publicnode.com'];
const OPENFOUR_HELPER_ABI = [{
  type: 'function',
  name: 'getCurveLiquiditySnapshot',
  stateMutability: 'view',
  inputs: [{ name: 'token', type: 'address' }],
  outputs: [{
    name: 'snapshot',
    type: 'tuple',
    components: [
      { name: 'available', type: 'bool' },
      { name: 'initialQuoteLiquidity', type: 'uint256' },
      { name: 'initialTokenLiquidity', type: 'uint256' },
      { name: 'currentQuoteLiquidity', type: 'uint256' },
      { name: 'currentTokenLiquidity', type: 'uint256' },
      { name: 'remainingForSale', type: 'uint256' },
      { name: 'totalRaised', type: 'uint256' },
      { name: 'lastPrice', type: 'uint256' },
    ],
  }],
}];
const BNB_USD_ORACLE_ABI = [
  {
    type: 'function', name: 'decimals', stateMutability: 'view', inputs: [],
    outputs: [{ name: '', type: 'uint8' }],
  },
  {
    type: 'function', name: 'latestRoundData', stateMutability: 'view', inputs: [],
    outputs: [
      { name: 'roundId', type: 'uint80' }, { name: 'answer', type: 'int256' },
      { name: 'startedAt', type: 'uint256' }, { name: 'updatedAt', type: 'uint256' },
      { name: 'answeredInRound', type: 'uint80' },
    ],
  },
];
const RECORD = DEPLOYED
  ? JSON.parse(await readFile(path.join(ROOT, 'deployments', 'bsc-mainnet.json'), 'utf8'))
  : undefined;
const OWNER = getAddress(RECORD?.deployer ?? '0xAD9ed10Fac1926001FEc9F84bf39625f671bd4d1');
const CLASSIFIER = getAddress(RECORD?.contracts?.PoolClassifierV1?.predictedAddress ?? '0x0000000000000000000000000000000000001001');
const LENS = getAddress(RECORD?.contracts?.TokenPriceLensV1?.predictedAddress ?? '0x0000000000000000000000000000000000001002');
const SIMULATOR = getAddress(RECORD?.contracts?.UnifiedTaxSimulatorV1?.predictedAddress ?? '0x0000000000000000000000000000000000001003');

function assert(condition, message) { if (!condition) throw new Error(message); }
function field(value, name, index) { return value && typeof value === 'object' && name in value ? value[name] : value?.[index]; }
function bigintJson(_key, value) { return typeof value === 'bigint' ? value.toString() : value; }
function emptyRoute() { return { legs: [], poolHopCount: 0, routeHash: zeroHash }; }
function emptyPlan() {
  return {
    mainRoute: emptyRoute(), feeRoute: emptyRoute(), feeAnchor: zeroAddress, feeSettlement: zeroAddress,
    sourceFeeAmount: 0n, expectedUserAmountOut: 0n, userAmountOutMin: 0n, expectedSettledFee: 0n,
    feeAmountOutMin: 0n, behaviorFlags: 0n, planHash: zeroHash,
  };
}

function scientificNumber(mantissa, exponent10) {
  return Number(`${BigInt(mantissa).toString()}e${Number(exponent10)}`);
}

function errorData(error) {
  let current = error;
  for (let depth = 0; current && depth < 8; depth += 1) {
    if (typeof current.data === 'string' && current.data.startsWith('0x')) return current.data;
    if (typeof current.details === 'string') {
      const match = current.details.match(/0x[0-9a-fA-F]{8,}/);
      if (match) return match[0];
    }
    current = current.cause;
  }
  return undefined;
}

async function quoteBest(client, tokenIn, tokenOut, amountIn) {
  const data = encodeFunctionData({ abi: QUOTE_ABI, functionName: 'quoteBestExactInputV7', args: [{ tokenIn, tokenOut, amountIn, slippageBps: 100 }] });
  const call = await client.call({ to: FIXTURE.contracts.quoteFacade, data, gas: 100_000_000n });
  const decoded = decodeFunctionResult({ abi: QUOTE_ABI, functionName: 'quoteBestExactInputV7', data: call.data });
  assert(field(decoded, 'ok', 0), `V7 quote failed: ${field(decoded, 'reason', 2)}`);
  return field(decoded, 'plan', 1);
}

async function validateClient(rpcUrl, artifacts) {
  const client = createPublicClient({ chain: bsc, transport: http(rpcUrl, { timeout: 90_000, retryCount: 1 }) });
  assert(await client.getChainId() === 56, `${rpcUrl}: wrong chain`);
  for (const address of Object.values(FIXTURE.contracts)) {
    assert(isAddress(address, { strict: true }), `${address}: bad checksum`);
    const code = await client.getCode({ address });
    assert(code && code !== '0x', `${address}: no runtime`);
  }

  const classifierTokens = ['fourMeme', 'openFour', 'flap', 'cheese', 'standard'].map((key) => FIXTURE.tokens[key].address);
  const classifierData = encodeFunctionData({
    abi: artifacts.PoolClassifierV1.abi,
    functionName: 'classifyTokens',
    args: [classifierTokens],
  });
  const classifierCall = await client.call({
    to: CLASSIFIER,
    data: classifierData,
    ...(DEPLOYED ? {} : { stateOverride: [{ address: CLASSIFIER, code: artifacts.PoolClassifierV1.runtime }] }),
  });
  const classifications = decodeFunctionResult({
    abi: artifacts.PoolClassifierV1.abi,
    functionName: 'classifyTokens',
    data: classifierCall.data,
  });
  const actualKinds = [...classifications].map((entry) => Number(field(entry, 'kind', 0)));
  const expectedKinds = ['fourMeme', 'openFour', 'flap', 'cheese', 'standard'].map((key) => FIXTURE.tokens[key].kind);
  assert(JSON.stringify(actualKinds) === JSON.stringify(expectedKinds), `${rpcUrl}: classifier kinds ${actualKinds}`);

  const priceData = encodeFunctionData({
    abi: artifacts.TokenPriceLensV1.abi,
    functionName: 'getTokenPrices',
    args: [FIXTURE.contracts.quoteFacade, [
      { kind: 0, token: FIXTURE.tokens.usdt.address, cachedRoute: emptyRoute() },
      { kind: 1, token: FIXTURE.tokens.fourMeme.address, cachedRoute: emptyRoute() },
    ]],
  });
  const priceOverride = DEPLOYED ? undefined : [{ address: LENS, code: artifacts.TokenPriceLensV1.runtime }];
  const startedAt = performance.now();
  let priceCall;
  let prices;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    priceCall = await client.call({
      to: LENS,
      data: priceData,
      gas: 125_000_000n,
      ...(priceOverride ? { stateOverride: priceOverride } : {}),
    });
    prices = decodeFunctionResult({ abi: artifacts.TokenPriceLensV1.abi, functionName: 'getTokenPrices', data: priceCall.data });
    if (prices.every((entry) => Number(field(entry, 'status', 0)) === 1)) break;
  }
  const durationMs = performance.now() - startedAt;
  assert(prices.length === 2, `${rpcUrl}: price result length`);
  assert(
    prices.every((entry) => Number(field(entry, 'status', 0)) === 1),
    `${rpcUrl}: price unavailable ${prices.map((entry) => `${field(entry, 'status', 0)}/${field(entry, 'source', 1)}`).join(',')}`,
  );
  assert(prices.every((entry) => BigInt(field(entry, 'priceUsdMantissa', 2)) > 0n), `${rpcUrl}: zero price`);

  const hotPairPlan = await quoteBest(
    client,
    FIXTURE.tokens.hotPairIn.address,
    FIXTURE.tokens.hotPairOut.address,
    10n ** BigInt(FIXTURE.tokens.hotPairIn.decimals),
  );
  const pairPriceData = encodeFunctionData({
    abi: artifacts.TokenPriceLensV1.abi,
    functionName: 'getPairTokenPrices',
    args: [FIXTURE.contracts.quoteFacade, [
      { kind: 0, token: FIXTURE.tokens.hotPairIn.address, cachedRoute: emptyRoute() },
      { kind: 0, token: FIXTURE.tokens.hotPairOut.address, cachedRoute: emptyRoute() },
    ], hotPairPlan.mainRoute],
  });
  const pairPriceCall = await client.call({
    to: LENS,
    data: pairPriceData,
    gas: 125_000_000n,
    ...(priceOverride ? { stateOverride: priceOverride } : {}),
  });
  const [pairPrices, pairReconciliation] = decodeFunctionResult({
    abi: artifacts.TokenPriceLensV1.abi,
    functionName: 'getPairTokenPrices',
    data: pairPriceCall.data,
  });
  assert(pairPrices.length === 2, `${rpcUrl}: pair price result length`);
  assert(pairPrices.every((entry) => Number(field(entry, 'status', 0)) === 1), `${rpcUrl}: pair price unavailable`);
  assert(field(pairReconciliation, 'applied', 0) === true, `${rpcUrl}: pair reconciliation was not applied`);
  const pairRateX18 = BigInt(field(pairReconciliation, 'pairRateX18', 2));
  assert(pairRateX18 > 0n, `${rpcUrl}: pair spot rate missing`);
  const pairInUsd = scientificNumber(field(pairPrices[0], 'priceUsdMantissa', 2), field(pairPrices[0], 'priceUsdExponent10', 3));
  const pairOutUsd = scientificNumber(field(pairPrices[1], 'priceUsdMantissa', 2), field(pairPrices[1], 'priceUsdExponent10', 3));
  const expectedPairRate = Number(pairRateX18) / 1e18;
  const actualPairRate = pairInUsd / pairOutUsd;
  const pairRateRelativeError = Math.abs(actualPairRate - expectedPairRate) / expectedPairRate;
  assert(pairRateRelativeError <= 1e-12, `${rpcUrl}: reconciled pair rate mismatch ${actualPairRate}/${expectedPairRate}`);

  const mixedSpotData = encodeFunctionData({
    abi: artifacts.TokenPriceLensV1.abi,
    functionName: 'getTokenPrices',
    args: [FIXTURE.contracts.quoteFacade, [{
      kind: 0,
      token: FIXTURE.tokens.mixedV3V2Spot.address,
      cachedRoute: emptyRoute(),
    }]],
  });
  const mixedSpotCall = await client.call({
    to: LENS,
    data: mixedSpotData,
    gas: 125_000_000n,
    ...(priceOverride ? { stateOverride: priceOverride } : {}),
  });
  const [mixedSpot] = decodeFunctionResult({
    abi: artifacts.TokenPriceLensV1.abi,
    functionName: 'getTokenPrices',
    data: mixedSpotCall.data,
  });
  const mixedMantissa = BigInt(field(mixedSpot, 'priceUsdMantissa', 2));
  assert(Number(field(mixedSpot, 'status', 0)) === 1, `${rpcUrl}: mixed V3/V2 price unavailable`);
  assert(Number(field(mixedSpot, 'source', 1)) === 2, `${rpcUrl}: mixed V3/V2 did not use pool spot`);
  assert(field(mixedSpot, 'hasQuoteComparison', 4) === true, `${rpcUrl}: mixed V3/V2 quote comparison missing`);
  assert(field(mixedSpot, 'priceRouteReusable', 7) === true, `${rpcUrl}: mixed V3/V2 route not reusable`);
  assert(Number(field(mixedSpot, 'priceUsdExponent10', 3)) === -24, `${rpcUrl}: mixed V3/V2 price exponent changed`);
  assert(mixedMantissa > 0n, `${rpcUrl}: mixed V3/V2 spot price is not positive`);

  const regressionBlock = await client.getBlockNumber();
  const openFourRegressionData = encodeFunctionData({
    abi: artifacts.TokenPriceLensV1.abi,
    functionName: 'getTokenPrices',
    args: [FIXTURE.contracts.quoteFacade, [{
      kind: FIXTURE.tokens.openFourPriceRegression.kind,
      token: FIXTURE.tokens.openFourPriceRegression.address,
      cachedRoute: emptyRoute(),
    }]],
  });
  const openFourRegressionCall = await client.call({
    to: LENS,
    data: openFourRegressionData,
    gas: 125_000_000n,
    blockNumber: regressionBlock,
    ...(priceOverride ? { stateOverride: priceOverride } : {}),
  });
  const [openFourRegression] = decodeFunctionResult({
    abi: artifacts.TokenPriceLensV1.abi,
    functionName: 'getTokenPrices',
    data: openFourRegressionCall.data,
  });
  const snapshot = await client.readContract({
    address: FIXTURE.contracts.openFourHelper,
    abi: OPENFOUR_HELPER_ABI,
    functionName: 'getCurveLiquiditySnapshot',
    args: [FIXTURE.tokens.openFourPriceRegression.address],
    blockNumber: regressionBlock,
  });
  const oracleDecimals = await client.readContract({
    address: FIXTURE.contracts.bnbUsdOracle,
    abi: BNB_USD_ORACLE_ABI,
    functionName: 'decimals',
    blockNumber: regressionBlock,
  });
  const [, oracleAnswer] = await client.readContract({
    address: FIXTURE.contracts.bnbUsdOracle,
    abi: BNB_USD_ORACLE_ABI,
    functionName: 'latestRoundData',
    blockNumber: regressionBlock,
  });
  assert(snapshot.available && snapshot.lastPrice > 0n, `${rpcUrl}: OpenFour regression snapshot unavailable`);
  assert(oracleAnswer > 0n, `${rpcUrl}: BNB/USD oracle unavailable for OpenFour regression`);
  const expectedOpenFourUsd = Number(oracleAnswer) / (10 ** Number(oracleDecimals))
    * Number(snapshot.lastPrice) / 1e18;
  const actualOpenFourUsd = scientificNumber(
    field(openFourRegression, 'priceUsdMantissa', 2),
    field(openFourRegression, 'priceUsdExponent10', 3),
  );
  const openFourRelativeError = Math.abs(actualOpenFourUsd - expectedOpenFourUsd) / expectedOpenFourUsd;
  assert(Number(field(openFourRegression, 'status', 0)) === 1, `${rpcUrl}: OpenFour regression price unavailable`);
  assert(Number(field(openFourRegression, 'source', 1)) === 2, `${rpcUrl}: OpenFour regression did not use pool spot`);
  assert(openFourRelativeError <= 1e-12, `${rpcUrl}: OpenFour snapshot price mismatch ${actualOpenFourUsd}/${expectedOpenFourUsd}`);

  const pathSeed = await quoteBest(client, FIXTURE.tokens.usdt.address, FIXTURE.contracts.wrappedNative, 10n ** 18n);
  const simulatorData = encodeFunctionData({
    abi: artifacts.UnifiedTaxSimulatorV1.abi,
    functionName: 'simulatePathTax',
    args: [{
      quoteFacade: FIXTURE.contracts.quoteFacade,
      executor: FIXTURE.contracts.executor,
      tokenIn: FIXTURE.tokens.usdt.address,
      tokenOut: FIXTURE.contracts.wrappedNative,
      slippageBps: 100,
      fundingMode: 0,
      fundingSeedPlan: emptyPlan(),
      fundingHints: [],
      pathSeedPlan: pathSeed,
      attemptGasLimit: 8_000_000n,
    }],
  });
  const simulatorBalanceBefore = await client.getBalance({ address: SIMULATOR });
  if (REQUIRE_FUNDED) assert(simulatorBalanceBefore === 1_000_000_000_000_000n, `${rpcUrl}: simulator funding mismatch`);
  let simulation;
  try {
    await client.call({
      account: OWNER,
      to: SIMULATOR,
      data: simulatorData,
      gas: 120_000_000n,
      ...(!DEPLOYED ? {
        stateOverride: [{ address: SIMULATOR, code: artifacts.UnifiedTaxSimulatorV1.runtime, balance: 1_000_000_000_000_000n }],
      } : {}),
    });
    throw new Error(`${rpcUrl}: simulator did not revert with a result`);
  } catch (error) {
    const data = errorData(error);
    assert(data, `${rpcUrl}: simulator revert data missing`);
    simulation = decodeErrorResult({ abi: artifacts.UnifiedTaxSimulatorV1.abi, data });
    assert(
      simulation.errorName === 'PathTaxSimulationResult',
      `${rpcUrl}: simulator error ${simulation.errorName} ${JSON.stringify(simulation.args, bigintJson)}`,
    );
  }
  const nativePathSeed = await quoteBest(
    client,
    FIXTURE.contracts.wrappedNative,
    FIXTURE.tokens.usdt.address,
    1_000_000_000_000_000n,
  );
  const nativeSimulatorData = encodeFunctionData({
    abi: artifacts.UnifiedTaxSimulatorV1.abi,
    functionName: 'simulatePathTax',
    args: [{
      quoteFacade: FIXTURE.contracts.quoteFacade,
      executor: FIXTURE.contracts.executor,
      tokenIn: FIXTURE.contracts.wrappedNative,
      tokenOut: FIXTURE.tokens.usdt.address,
      slippageBps: 100,
      fundingMode: 0,
      fundingSeedPlan: emptyPlan(),
      fundingHints: [],
      pathSeedPlan: nativePathSeed,
      attemptGasLimit: 8_000_000n,
    }],
  });
  let nativeInputSimulation;
  try {
    await client.call({
      account: OWNER,
      to: SIMULATOR,
      data: nativeSimulatorData,
      gas: 120_000_000n,
      ...(!DEPLOYED ? {
        stateOverride: [{ address: SIMULATOR, code: artifacts.UnifiedTaxSimulatorV1.runtime, balance: 1_000_000_000_000_000n }],
      } : {}),
    });
    throw new Error(`${rpcUrl}: native-input simulator did not revert with a result`);
  } catch (error) {
    const data = errorData(error);
    assert(data, `${rpcUrl}: native-input simulator revert data missing`);
    nativeInputSimulation = decodeErrorResult({ abi: artifacts.UnifiedTaxSimulatorV1.abi, data });
    assert(
      nativeInputSimulation.errorName === 'PathTaxSimulationResult',
      `${rpcUrl}: native-input simulator error ${nativeInputSimulation.errorName} ${JSON.stringify(nativeInputSimulation.args, bigintJson)}`,
    );
  }
  const simulatorBalanceAfter = await client.getBalance({ address: SIMULATOR });
  assert(simulatorBalanceAfter === simulatorBalanceBefore, `${rpcUrl}: simulator balance changed during eth_call`);

  return {
    rpcUrl,
    classifierKinds: actualKinds,
    priceDurationMs: Math.round(durationMs * 100) / 100,
    prices: prices.map((entry) => ({
      status: Number(field(entry, 'status', 0)),
      source: Number(field(entry, 'source', 1)),
      mantissa: BigInt(field(entry, 'priceUsdMantissa', 2)),
      exponent10: Number(field(entry, 'priceUsdExponent10', 3)),
      routeOrigin: Number(field(entry, 'routeOrigin', 6)),
    })),
    hotPairReconciliation: {
      tokenIn: FIXTURE.tokens.hotPairIn.address,
      tokenOut: FIXTURE.tokens.hotPairOut.address,
      routeHash: hotPairPlan.mainRoute.routeHash,
      applied: field(pairReconciliation, 'applied', 0),
      anchorIndex: Number(field(pairReconciliation, 'anchorIndex', 1)),
      pairRateX18,
      actualPairRate,
      relativeError: pairRateRelativeError,
    },
    mixedV3V2Spot: {
      status: Number(field(mixedSpot, 'status', 0)),
      source: Number(field(mixedSpot, 'source', 1)),
      mantissa: mixedMantissa,
      exponent10: Number(field(mixedSpot, 'priceUsdExponent10', 3)),
      deviationBps: BigInt(field(mixedSpot, 'quoteSpotDeviationBps', 5)),
      routeOrigin: Number(field(mixedSpot, 'routeOrigin', 6)),
      priceRouteReusable: field(mixedSpot, 'priceRouteReusable', 7),
      routeHash: field(mixedSpot, 'discoveredPlan', 8).mainRoute.routeHash,
    },
    openFourRegressionSpot: {
      token: FIXTURE.tokens.openFourPriceRegression.address,
      blockNumber: regressionBlock,
      actualUsd: actualOpenFourUsd,
      expectedUsd: expectedOpenFourUsd,
      relativeError: openFourRelativeError,
      snapshotLastPrice: snapshot.lastPrice,
    },
    simulator: Object.fromEntries(simulation.args.map((value, index) => [
      ['expectedUserAmountOut', 'actualUserAmountOut', 'uncoveredPathTaxBps', 'actualAmountInA', 'fundingRouteHash', 'pathRouteHash'][index],
      value,
    ])),
    nativeInputSimulator: Object.fromEntries(nativeInputSimulation.args.map((value, index) => [
      ['expectedUserAmountOut', 'actualUserAmountOut', 'uncoveredPathTaxBps', 'actualAmountInA', 'fundingRouteHash', 'pathRouteHash'][index],
      value,
    ])),
    simulatorBalanceWei: simulatorBalanceAfter,
  };
}

async function main() {
  const artifacts = await compileHelpers({ ownerAddress: OWNER });
  const reports = [];
  for (const rpcUrl of RPC_URLS) reports.push(await validateClient(rpcUrl, artifacts));
  assert(reports[0].classifierKinds.join(',') === reports[1].classifierKinds.join(','), 'RPC classifier disagreement');
  const firstMixedSpot = reports[0].mixedV3V2Spot;
  const secondMixedSpot = reports[1].mixedV3V2Spot;
  const mixedSpotMax = firstMixedSpot.mantissa > secondMixedSpot.mantissa
    ? firstMixedSpot.mantissa
    : secondMixedSpot.mantissa;
  const mixedSpotDiff = firstMixedSpot.mantissa > secondMixedSpot.mantissa
    ? firstMixedSpot.mantissa - secondMixedSpot.mantissa
    : secondMixedSpot.mantissa - firstMixedSpot.mantissa;
  assert(
    firstMixedSpot.routeHash === secondMixedSpot.routeHash
      && firstMixedSpot.exponent10 === secondMixedSpot.exponent10
      && mixedSpotDiff * 10_000n <= mixedSpotMax * 100n,
    'RPC mixed V3/V2 spot disagreement',
  );
  process.stdout.write(`${JSON.stringify({
    ok: true,
    readOnly: true,
    writes: 0,
    mode: REQUIRE_FUNDED ? 'funded' : DEPLOYED ? 'deployed' : 'candidate',
    candidate: Object.fromEntries(Object.entries(artifacts).map(([name, artifact]) => [name, {
      creationBytes: artifact.creationBytes,
      runtimeBytes: artifact.runtimeBytes,
      creationHash: artifact.creationHash,
      runtimeHash: artifact.runtimeHash,
    }])),
    reports,
  }, bigintJson, 2)}\n`);
}

main().catch((error) => {
  console.error('[validate-bsc-unified-helpers] failed');
  console.error(error);
  process.exit(1);
});
