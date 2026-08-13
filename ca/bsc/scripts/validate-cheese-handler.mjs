import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  createPublicClient,
  decodeFunctionResult,
  encodeFunctionData,
  getAddress,
  http,
  keccak256,
  parseAbi,
  toFunctionSelector,
} from 'viem';
import { bsc } from 'viem/chains';

const ROOT = process.cwd();
const HANDLER_FILE = path.join(ROOT, 'ca', 'bsc', 'Handler.sol');
const BSC_RPC_URL = process.env.BSC_RPC_URL || 'https://bsc-dataseed.binance.org';

const BNB_USD_ORACLE = '0x0567F2323251f0Aab15c8dFb1967E4e8A7D42aeE';
const CHEESE_POOL_MANAGER = '0xD9CcE715619fA9082d21375B6B37A3a0d99138F4';
const CHEESE_SELECTOR_STORAGE_NAMESPACE = '0xc8fcad8db84d3cc18b4c41d551ea0ee66dd599cde068d998e57d5e09332c131c';
const CANDIDATE_HANDLER = '0x1000000000000000000000000000000000000004';
const ROUTEFI_CONTRACTS = {
  quoteEngine: '0x2c4d3753396133b928115d3f77E5E616bCB93eAa',
  swapExecutor: '0x5676367988904FDc749ADC994686Bbb1DB2e2184',
};
const ONE_X18 = 10n ** 18n;
const BUY_QUOTE_IN = 10n ** 15n;
const SELL_BASE_TOKENS = 1_000n;

// 用户提供的完整地址；校验和、字节码、池状态和税率均在固定区块再次验证。
const SAMPLES = [
  {
    token: '0x6977804F1B60068Fd2F575BfD647a90739c36666',
    expectedState: 0,
    expectedTokenType: 0,
    expectedBuyTaxBps: 0n,
    expectedSellTaxBps: 0n,
    label: '进行中/无税/Optimus',
  },
  {
    token: '0xD012eb2C6bae391DF55cce8Fdd3D642311d66666',
    expectedState: 0,
    expectedTokenType: 0,
    expectedBuyTaxBps: 0n,
    expectedSellTaxBps: 0n,
    label: '进行中/无税/MEMEFi',
  },
  {
    token: '0xC1ECb71022d432f2DAdF40851784769491df6666',
    expectedState: 0,
    expectedTokenType: 3,
    expectedBuyTaxBps: 100n,
    expectedSellTaxBps: 100n,
    label: '进行中/有税 1%/Cheesepad',
  },
  {
    token: '0xefE808cd97c534aC6925786c0865c76c528C6666',
    expectedState: 0,
    expectedTokenType: 3,
    expectedBuyTaxBps: 200n,
    expectedSellTaxBps: 200n,
    label: '进行中/有税 2%/SHITCOIN',
  },
  {
    token: '0xC767435d71CffD97201b5993f668ffDFD7E16666',
    expectedState: 1,
    expectedTokenType: 3,
    expectedBuyTaxBps: 200n,
    expectedSellTaxBps: 200n,
    label: '已发射/有税 2%/Young Peezy',
  },
  {
    token: '0xdF7F7831650474ACaF3ae8fa36a4348D3Dc46666',
    expectedState: 1,
    expectedTokenType: 0,
    expectedBuyTaxBps: 0n,
    expectedSellTaxBps: 0n,
    label: '已发射/无税/Baby CashCat',
  },
];
const EXISTING_POOL_REGRESSION = [
  { token: '0x36a3c3C4cE585467b267593e12c7cF72b04a4444', expectedKind: 1, label: 'FourMeme' },
  { token: '0x902d44f100a3F52C16123125d672E82a0bB89c8f', expectedKind: 2, label: 'OpenFour' },
  { token: '0xa9450cE7821a26F1Dcc0A8c760BC1b55132B7777', expectedKind: 3, label: 'Flap' },
  { token: '0x55d398326f99059fF775485246999027B3197955', expectedKind: 0, label: 'RouteFi/USDT' },
];
const CRITICAL_MANAGER_SIGNATURES = [
  'getBondingCurvePoolByToken(address)',
  'bondingCurveGraduationQuote(address)',
  'bondingCurveProgressBps(address)',
  'isBondingCurveSoldOut(address)',
  'quoteBuyBondingCurve(address,uint256)',
  'quoteSellBondingCurve(address,uint256)',
  'buyBondingCurve(address,uint256,uint256)',
  'buyBondingCurveAndGraduate(address,uint256,uint256)',
  'sellBondingCurve(address,uint256,uint256)',
];

const poolManagerAbi = parseAbi([
  'function implementator() view returns (address)',
  'function getBondingCurvePoolByToken(address token) view returns ((uint256 index,address owner,address token,address quoteToken,address fundManager,address router,uint256 initialBase,uint256 initialQuote,uint256 totalSellingBase,uint256 reserveBase,uint256 reserveQuote,uint8 state,uint256 listedAt,uint8 tokenType,address vault,address vaultFactory,string poolDetails) pool)',
  'function bondingCurveGraduationQuote(address fundManager) view returns (uint256)',
  'function bondingCurveProgressBps(address fundManager) view returns (uint256)',
  'function isBondingCurveSoldOut(address fundManager) view returns (bool)',
  'function quoteBuyBondingCurve(address fundManager,uint256 quoteIn) view returns (uint256 tokensOut)',
  'function quoteSellBondingCurve(address fundManager,uint256 baseIn) view returns (uint256 quoteOutAfterFee)',
]);
const tokenAbi = parseAbi([
  'function name() view returns (string)',
  'function symbol() view returns (string)',
  'function decimals() view returns (uint8)',
  'function configurator() view returns (address)',
]);
const taxTokenAbi = parseAbi([
  'function BUY_TAX_BPS() view returns (uint256)',
  'function SELL_TAX_BPS() view returns (uint256)',
  'function tradingStarted() view returns (bool)',
]);
const oracleAbi = parseAbi([
  'function decimals() view returns (uint8)',
  'function latestRoundData() view returns (uint80 roundId,int256 answer,uint256 startedAt,uint256 updatedAt,uint80 answeredInRound)',
]);
const handlerAbi = parseAbi([
  'function detectTokenPoolTypes(address[] tokens) view returns (int256[] poolTypes)',
  'function getTokenPrices((address quoteEngine,address swapExecutor) routeFi,(uint8 kind,address token)[] requests) returns (int256[] prices)',
  'function getTokenPricesV2((address quoteEngine,address swapExecutor) routeFi,(uint8 kind,address token)[] requests) returns ((uint8 status,uint8 source,uint256 priceUsdMantissa,int32 priceUsdExponent10,uint256 quoteSpotDeviationBps)[] results)',
]);

function parseArguments(args) {
  if (!args.length) return { handler: null };
  if (args.length !== 2 || args[0] !== '--handler') {
    throw new Error('Usage: validate-cheese-handler.mjs [--handler <exact EIP-55 address>]');
  }
  const handler = getAddress(args[1]);
  assert(handler === args[1], `--handler must use its exact EIP-55 checksum: ${handler}`);
  return { handler };
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function tupleField(value, name, index) {
  return value?.[name] ?? value?.[index];
}

function sameAddress(left, right) {
  return left.toLowerCase() === right.toLowerCase();
}

function pow10(exponent) {
  let value = 1n;
  for (let index = 0; index < exponent; index += 1) value *= 10n;
  return value;
}

function mulDiv(a, b, denominator) {
  return denominator === 0n ? 0n : (a * b) / denominator;
}

function absDiffBps(a, b) {
  if (a === 0n && b === 0n) return 0n;
  const denominator = a > b ? a : b;
  const difference = a > b ? a - b : b - a;
  return mulDiv(difference, 10_000n, denominator);
}

function quoteOutPerTokenX18(reserveBase, reserveQuote, baseDecimals, quoteDecimals) {
  if (baseDecimals >= quoteDecimals) {
    return mulDiv(reserveQuote, ONE_X18 * pow10(baseDecimals - quoteDecimals), reserveBase);
  }
  return mulDiv(reserveQuote, ONE_X18, reserveBase * pow10(quoteDecimals - baseDecimals));
}

function compileHandler() {
  const source = fs.readFileSync(HANDLER_FILE, 'utf8');
  const input = {
    language: 'Solidity',
    sources: { 'ca/bsc/Handler.sol': { content: source } },
    settings: {
      optimizer: { enabled: true, runs: 200 },
      viaIR: true,
      metadata: { appendCBOR: false },
      outputSelection: { '*': { '*': ['evm.bytecode.object', 'evm.deployedBytecode.object'] } },
    },
  };
  const output = execFileSync('cmd.exe', ['/c', 'npx solc@0.8.34 --standard-json'], {
    input: JSON.stringify(input),
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  const parsed = JSON.parse(output.slice(output.indexOf('{')));
  for (const entry of parsed.errors || []) {
    const message = entry.formattedMessage || entry.message;
    if (entry.severity === 'error') throw new Error(message);
    console.warn(message);
  }
  const compiled = parsed.contracts['ca/bsc/Handler.sol'].Handler;
  const creationBytes = compiled.evm.bytecode.object.length / 2;
  const runtimeBytes = compiled.evm.deployedBytecode.object.length / 2;
  assert(runtimeBytes <= 23_500, `Handler runtime ${runtimeBytes} bytes exceeds project warning line`);
  console.log(`Handler compile: creation=${creationBytes} bytes, runtime=${runtimeBytes} bytes`);
  return compiled.evm.deployedBytecode.object;
}

async function readContract(client, address, abi, functionName, args, blockNumber) {
  return client.readContract({ address, abi, functionName, args: args || [], blockNumber });
}

async function readTaxState(client, token, blockNumber) {
  try {
    const [buyTaxBps, sellTaxBps, tradingStarted] = await Promise.all([
      readContract(client, token, taxTokenAbi, 'BUY_TAX_BPS', [], blockNumber),
      readContract(client, token, taxTokenAbi, 'SELL_TAX_BPS', [], blockNumber),
      readContract(client, token, taxTokenAbi, 'tradingStarted', [], blockNumber),
    ]);
    return { buyTaxBps, sellTaxBps, tradingStarted };
  } catch {
    return { buyTaxBps: 0n, sellTaxBps: 0n, tradingStarted: false };
  }
}

async function expectQuoteRevert(client, functionName, args, blockNumber, label) {
  try {
    await readContract(client, CHEESE_POOL_MANAGER, poolManagerAbi, functionName, args, blockNumber);
  } catch {
    return;
  }
  throw new Error(`${label} ${functionName} should revert after launch`);
}

async function readBnbUsdX18(client, blockNumber) {
  const [decimals, round] = await Promise.all([
    readContract(client, BNB_USD_ORACLE, oracleAbi, 'decimals', [], blockNumber),
    readContract(client, BNB_USD_ORACLE, oracleAbi, 'latestRoundData', [], blockNumber),
  ]);
  const answer = tupleField(round, 'answer', 1);
  assert(answer > 0n, 'BNB/USD oracle returned a non-positive answer');
  return decimals <= 18
    ? answer * pow10(18 - Number(decimals))
    : answer / pow10(Number(decimals) - 18);
}

async function readSelectorFacet(client, signature, blockNumber) {
  const selector = toFunctionSelector(signature);
  const selectorWord = `${selector}${'0'.repeat(56)}`;
  const storageKey = keccak256(`${selectorWord}${CHEESE_SELECTOR_STORAGE_NAMESPACE.slice(2)}`);
  const storageValue = await client.getStorageAt({
    address: CHEESE_POOL_MANAGER,
    slot: storageKey,
    blockNumber,
  });
  assert(storageValue && BigInt(storageValue) !== 0n, `${signature} has no PoolManager facet`);
  const facet = getAddress(`0x${storageValue.slice(-40)}`);
  const code = await client.getCode({ address: facet, blockNumber });
  assert(code && code !== '0x', `${signature} facet ${facet} has no bytecode`);
  return { signature, facet, codeBytes: (code.length - 2) / 2 };
}

async function inspectSample(client, sample, blockNumber) {
  assert(getAddress(sample.token) === sample.token, `${sample.token} is not exact EIP-55 form`);
  const code = await client.getCode({ address: sample.token, blockNumber });
  assert(code && code !== '0x', `${sample.token} has no bytecode`);

  const [name, symbol, decimals, configurator, pool] = await Promise.all([
    readContract(client, sample.token, tokenAbi, 'name', [], blockNumber),
    readContract(client, sample.token, tokenAbi, 'symbol', [], blockNumber),
    readContract(client, sample.token, tokenAbi, 'decimals', [], blockNumber),
    readContract(client, sample.token, tokenAbi, 'configurator', [], blockNumber),
    readContract(client, CHEESE_POOL_MANAGER, poolManagerAbi, 'getBondingCurvePoolByToken', [sample.token], blockNumber),
  ]);

  assert(sameAddress(configurator, CHEESE_POOL_MANAGER), `${sample.token} configurator mismatch`);
  assert(sameAddress(tupleField(pool, 'token', 2), sample.token), `${sample.token} pool token mismatch`);
  assert(Number(tupleField(pool, 'state', 11)) === sample.expectedState, `${sample.token} state mismatch`);
  assert(Number(tupleField(pool, 'tokenType', 13)) === sample.expectedTokenType, `${sample.token} tokenType mismatch`);

  const fundManager = tupleField(pool, 'fundManager', 4);
  const [progressBps, graduationQuote, soldOut, taxState] = await Promise.all([
    readContract(client, CHEESE_POOL_MANAGER, poolManagerAbi, 'bondingCurveProgressBps', [fundManager], blockNumber),
    readContract(client, CHEESE_POOL_MANAGER, poolManagerAbi, 'bondingCurveGraduationQuote', [fundManager], blockNumber),
    readContract(client, CHEESE_POOL_MANAGER, poolManagerAbi, 'isBondingCurveSoldOut', [fundManager], blockNumber),
    readTaxState(client, sample.token, blockNumber),
  ]);
  assert(taxState.buyTaxBps === sample.expectedBuyTaxBps, `${sample.token} buy tax mismatch`);
  assert(taxState.sellTaxBps === sample.expectedSellTaxBps, `${sample.token} sell tax mismatch`);
  if (sample.expectedTokenType === 3) {
    assert(
      taxState.tradingStarted === (sample.expectedState !== 0),
      `${sample.token} tax-token tradingStarted mismatch`,
    );
  }
  assert(soldOut === (sample.expectedState !== 0), `${sample.token} sold-out flag mismatch`);

  const initialBase = tupleField(pool, 'initialBase', 6);
  const initialQuote = tupleField(pool, 'initialQuote', 7);
  const totalSellingBase = tupleField(pool, 'totalSellingBase', 8);
  const reserveBase = tupleField(pool, 'reserveBase', 9);
  const reserveQuote = tupleField(pool, 'reserveQuote', 10);
  const initialLiquidityBase = initialBase - totalSellingBase;
  const availableAmount = reserveBase > initialLiquidityBase ? reserveBase - initialLiquidityBase : 0n;
  const raisedAmount = reserveQuote > initialQuote ? reserveQuote - initialQuote : 0n;
  const spotQuoteX18 = quoteOutPerTokenX18(reserveBase, reserveQuote, Number(decimals), 18);

  let buyEstimate = 0n;
  let sellEstimate = 0n;
  if (sample.expectedState === 0) {
    const sellBaseIn = SELL_BASE_TOKENS * pow10(Number(decimals));
    [buyEstimate, sellEstimate] = await Promise.all([
      readContract(
        client,
        CHEESE_POOL_MANAGER,
        poolManagerAbi,
        'quoteBuyBondingCurve',
        [fundManager, BUY_QUOTE_IN],
        blockNumber,
      ),
      readContract(
        client,
        CHEESE_POOL_MANAGER,
        poolManagerAbi,
        'quoteSellBondingCurve',
        [fundManager, sellBaseIn],
        blockNumber,
      ),
    ]);
    assert(buyEstimate > 0n, `${sample.token} buy estimate is zero`);
    assert(sellEstimate > 0n, `${sample.token} sell estimate is zero`);
  } else {
    await Promise.all([
      expectQuoteRevert(client, 'quoteBuyBondingCurve', [fundManager, BUY_QUOTE_IN], blockNumber, sample.label),
      expectQuoteRevert(
        client,
        'quoteSellBondingCurve',
        [fundManager, SELL_BASE_TOKENS * pow10(Number(decimals))],
        blockNumber,
        sample.label,
      ),
    ]);
  }

  console.log(
    `${sample.label}: ${sample.token} code=${(code.length - 2) / 2} hash=${keccak256(code)} state=${sample.expectedState} progress=${progressBps} tax=${taxState.buyTaxBps}/${taxState.sellTaxBps} spotQuoteX18=${spotQuoteX18} buy=${buyEstimate} sell=${sellEstimate}`,
  );
  console.log(
    `  details: status=${sample.expectedState} available=${availableAmount} raised=${raisedAmount} target=${graduationQuote} symbol=${symbol} name=${name}`,
  );

  return {
    ...sample,
    decimals: Number(decimals),
    pool,
    spotQuoteX18,
    availableAmount,
    raisedAmount,
    graduationQuote,
    progressBps,
    buyEstimate,
    sellEstimate,
  };
}

async function callHandler(client, runtimeObject, handler, functionName, args, blockNumber) {
  const data = encodeFunctionData({ abi: handlerAbi, functionName, args });
  const result = await client.call({
    to: handler ?? CANDIDATE_HANDLER,
    data,
    blockNumber,
    ...(handler ? {} : { stateOverride: [{ address: CANDIDATE_HANDLER, code: `0x${runtimeObject}` }] }),
  });
  assert(result.data, `${handler ? 'deployed' : 'candidate'} Handler ${functionName} returned no data`);
  return decodeFunctionResult({ abi: handlerAbi, functionName, data: result.data });
}

async function validateHandler(client, runtimeObject, handler, samples, blockNumber) {
  const tokens = samples.map((sample) => sample.token);
  const call = (functionName, args) => callHandler(
    client,
    runtimeObject,
    handler,
    functionName,
    args,
    blockNumber,
  );
  const detected = await call('detectTokenPoolTypes', [tokens]);
  const expectedPoolKinds = samples.map((sample) => (sample.expectedState === 0 ? 4 : 0));
  assert(
    detected.every((value, index) => Number(value) === expectedPoolKinds[index]),
    `Handler detection mismatch: got ${detected.join(',')}, expected ${expectedPoolKinds.join(',')}`,
  );

  const existingPoolKinds = await call(
    'detectTokenPoolTypes',
    [EXISTING_POOL_REGRESSION.map((sample) => sample.token)],
  );
  assert(
    existingPoolKinds.every(
      (value, index) => Number(value) === EXISTING_POOL_REGRESSION[index].expectedKind,
    ),
    `existing pool detection regression: ${EXISTING_POOL_REGRESSION.map((sample, index) => `${sample.label}=${existingPoolKinds[index]}`).join(',')}`,
  );

  const activeSamples = samples.filter((sample) => sample.expectedState === 0);
  const activeRequests = activeSamples.map((sample) => ({ kind: 4, token: sample.token }));
  const [legacyPrices, scientificPrices, bnbUsdX18] = await Promise.all([
    call('getTokenPrices', [ROUTEFI_CONTRACTS, activeRequests]),
    call('getTokenPricesV2', [ROUTEFI_CONTRACTS, activeRequests]),
    readBnbUsdX18(client, blockNumber),
  ]);

  for (const [index, sample] of activeSamples.entries()) {
    const result = scientificPrices[index];
    const status = Number(tupleField(result, 'status', 0));
    const source = Number(tupleField(result, 'source', 1));
    const mantissa = tupleField(result, 'priceUsdMantissa', 2);
    const expectedUsdX18 = mulDiv(sample.spotQuoteX18, bnbUsdX18, ONE_X18);
    const deviationBps = absDiffBps(legacyPrices[index], expectedUsdX18);
    assert(status === 1, `${sample.token} Handler scientific status=${status}`);
    assert(source === 2, `${sample.token} Handler source=${source}, expected POOL_SPOT`);
    assert(mantissa > 0n, `${sample.token} Handler scientific mantissa is zero`);
    assert(legacyPrices[index] > 0n, `${sample.token} Handler legacy price is zero`);
    assert(deviationBps <= 1n, `${sample.token} Handler price deviates ${deviationBps} bps`);
    console.log(
      `  Handler price ${sample.token}: legacyUsdX18=${legacyPrices[index]} expectedUsdX18=${expectedUsdX18} deviation=${deviationBps}bps mantissa=${mantissa} exponent=${tupleField(result, 'priceUsdExponent10', 3)}`,
    );
  }

  const launchedSamples = samples.filter((sample) => sample.expectedState !== 0);
  const launchedCheeseResults = await call(
    'getTokenPricesV2',
    [ROUTEFI_CONTRACTS, launchedSamples.map((sample) => ({ kind: 4, token: sample.token }))],
  );
  for (const [index, result] of launchedCheeseResults.entries()) {
    assert(
      Number(tupleField(result, 'status', 0)) === 0,
      `${launchedSamples[index].token} must not keep using Cheese price after launch`,
    );
  }

  const launchedRouteFiResults = await call(
    'getTokenPricesV2',
    [ROUTEFI_CONTRACTS, launchedSamples.map((sample) => ({ kind: 0, token: sample.token }))],
  );
  for (const [index, result] of launchedRouteFiResults.entries()) {
    const status = Number(tupleField(result, 'status', 0));
    const mantissa = tupleField(result, 'priceUsdMantissa', 2);
    assert(status === 1 && mantissa > 0n, `${launchedSamples[index].token} RouteFi post-launch price unavailable`);
    console.log(
      `  RouteFi post-launch ${launchedSamples[index].token}: source=${tupleField(result, 'source', 1)} mantissa=${mantissa} exponent=${tupleField(result, 'priceUsdExponent10', 3)}`,
    );
  }

  const maxBatchSamples = Array.from(
    { length: 20 },
    (_, index) => activeSamples[index % activeSamples.length],
  );
  const [maxBatchDetection, maxBatchPrices] = await Promise.all([
    call(
      'detectTokenPoolTypes',
      [maxBatchSamples.map((sample) => sample.token)],
    ),
    call(
      'getTokenPricesV2',
      [
        ROUTEFI_CONTRACTS,
        maxBatchSamples.map((sample) => ({ kind: 4, token: sample.token })),
      ],
    ),
  ]);
  assert(maxBatchDetection.every((value) => Number(value) === 4), '20-item Cheese detection batch failed');
  assert(
    maxBatchPrices.every((result) => Number(tupleField(result, 'status', 0)) === 1),
    '20-item Cheese price batch failed',
  );

  console.log(`Handler detection: ${detected.join(',')} (CHEESE=4, launched ROUTEFI=0)`);
  console.log(`Existing pool detection regression: ${existingPoolKinds.join(',')} (expected 1,2,3,0)`);
  console.log('Handler max batch: 20 Cheese detections + 20 Cheese prices PASS');
  console.log('RPC shape: one batched detection call + one batched active-price call for all six samples');
}

async function main() {
  const { handler } = parseArguments(process.argv.slice(2));
  const runtimeObject = compileHandler();
  const client = createPublicClient({ chain: bsc, transport: http(BSC_RPC_URL) });
  const [chainId, blockNumber] = await Promise.all([client.getChainId(), client.getBlockNumber()]);
  assert(chainId === 56, `wrong RPC chain: expected 56, received ${chainId}`);
  assert(getAddress(CHEESE_POOL_MANAGER) === CHEESE_POOL_MANAGER, 'PoolManager checksum mismatch');
  if (handler) {
    const deployedCode = await client.getCode({ address: handler, blockNumber });
    assert(deployedCode && deployedCode !== '0x', `deployed Handler ${handler} has no bytecode`);
    assert(
      (deployedCode.length - 2) / 2 === runtimeObject.length / 2,
      `deployed Handler runtime size mismatch: ${(deployedCode.length - 2) / 2} != ${runtimeObject.length / 2}`,
    );
    assert(
      keccak256(deployedCode) === keccak256(`0x${runtimeObject}`),
      'deployed Handler runtime hash does not match the locally compiled candidate',
    );
    console.log(`deployed Handler target=${handler} runtime=${(deployedCode.length - 2) / 2} bytes`);
  }

  const managerCode = await client.getCode({ address: CHEESE_POOL_MANAGER, blockNumber });
  assert(managerCode && managerCode !== '0x', 'Cheese PoolManager has no bytecode');
  const implementator = await readContract(
    client,
    CHEESE_POOL_MANAGER,
    poolManagerAbi,
    'implementator',
    [],
    blockNumber,
  );
  const implementatorCode = await client.getCode({ address: implementator, blockNumber });
  console.log(
    `snapshot block=${blockNumber} manager=${CHEESE_POOL_MANAGER} managerCode=${(managerCode.length - 2) / 2} implementator=${implementator} implementatorCode=${implementatorCode ? (implementatorCode.length - 2) / 2 : 0}`,
  );
  const selectorFacets = [];
  for (const signature of CRITICAL_MANAGER_SIGNATURES) {
    selectorFacets.push(await readSelectorFacet(client, signature, blockNumber));
  }
  console.log(
    `PoolManager selector facets: ${selectorFacets.map((entry) => `${entry.signature}=>${entry.facet}(${entry.codeBytes})`).join(', ')}`,
  );

  const samples = [];
  for (const sample of SAMPLES) samples.push(await inspectSample(client, sample, blockNumber));
  await validateHandler(client, runtimeObject, handler, samples, blockNumber);
  console.log(handler
    ? 'Cheese Handler deployed validation: PASS (read-only; no transaction broadcast)'
    : 'Cheese Handler candidate validation: PASS (read-only/state-override; no transaction broadcast)');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
