import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  createPublicClient,
  decodeAbiParameters,
  decodeFunctionResult,
  encodeFunctionData,
  http,
  parseAbiParameters,
  parseAbi,
} from 'viem';
import { bsc } from 'viem/chains';

const ROOT = process.cwd();
const CONTRACT_FILE = path.join(ROOT, 'ca', 'bsc', 'Handler.sol');
const DEFAULT_TOKEN = '0xd5f6ef5deabe61e6d5cdb49bfb6f156f2c1ca715';
const BSC_RPC_URL = process.env.BSC_RPC_URL || 'https://bsc-dataseed.binance.org';
const HANDLER_ADDRESS = process.env.PRICE_HANDLER_ADDRESS;

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
// User-confirmed BSC deployments; local EIP-55 validation passed.
const ROUTEFI_CONTRACTS = {
  quoteEngine: '0x2c4d3753396133b928115d3f77E5E616bCB93eAa',
  swapExecutor: '0x7DFF5d775C1cAf95797F465fc09E1982F87a59e9',
};
const QUOTE_ENGINE = ROUTEFI_CONTRACTS.quoteEngine;
const WBNB = '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c';
const BNB_USD_ORACLE = '0x0567F2323251f0Aab15c8dFb1967E4e8A7D42aeE';
const UNISWAP_V4_STATE_VIEW = '0xd13Dd3D6E93f276FAfc9Db9E6BB47C1180aeE0c4';
const FOURMEME = '0x5c952063c7fc8610FFDB798152D69F0B9550762b';
const OPENFOUR = '0xebe7b6C1089D9F72aD07f34E36d898e44E5e27f3';
const OPENFOUR_HELPER = '0x97DA82f56FEF1A0B974587a48135fa9dA2A4E905';
const FLAP = '0xe2cE6ab80874Fa9Fa2aAE65D277Dd6B8e65C9De0';
const DEFAULT_TOKEN_ARG = process.argv[2] || DEFAULT_TOKEN;
const ONE_X18 = 10n ** 18n;
const Q96 = 2n ** 96n;
const DEFAULT_PROBE_USD_X18 = 10n * ONE_X18;
const DEFAULT_SLIPPAGE_BPS = 100;
const PROTOCOL_CUSTOM_ROUTER = 3;
const PROTOCOL_NATIVE_BRIDGE = 5;
const INTERNAL_PRICE_SAMPLES = [
  { label: 'FourMeme', kind: 1, token: '0x36a3c3C4cE585467b267593e12c7cF72b04a4444' },
  { label: 'OpenFour', kind: 2, token: '0x902d44f100a3F52C16123125d672E82a0bB89c8f' },
  { label: 'Flap', kind: 3, token: '0xa9450cE7821a26F1Dcc0A8c760BC1b55132B7777' },
];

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

const oracleAbi = parseAbi([
  'function decimals() view returns (uint8)',
  'function latestRoundData() view returns (uint80 roundId,int256 answer,uint256 startedAt,uint256 updatedAt,uint80 answeredInRound)',
]);

const erc20Abi = parseAbi(['function decimals() view returns (uint8)']);
const v2Abi = parseAbi([
  'function token0() view returns (address)',
  'function token1() view returns (address)',
  'function getReserves() view returns (uint112 reserve0,uint112 reserve1,uint32 blockTimestampLast)',
]);
const v3Abi = parseAbi([
  'function token0() view returns (address)',
  'function token1() view returns (address)',
  'function slot0() view returns (uint160 sqrtPriceX96,int24 tick,uint16 observationIndex,uint16 observationCardinality,uint16 observationCardinalityNext,uint32 feeProtocol,bool unlocked)',
  'function liquidity() view returns (uint128)',
]);
const v4StateAbi = parseAbi([
  'function getSlot0(bytes32 poolId) view returns (uint160 sqrtPriceX96,int24 tick,uint24 protocolFee,uint24 lpFee)',
  'function getLiquidity(bytes32 poolId) view returns (uint128 liquidity)',
]);
const handlerAbi = parseAbi([
  'function getTokenPrices((address quoteEngine,address swapExecutor) routeFi,(uint8 kind,address token)[] requests) returns (int256[] prices)',
  'function getTokenPricesV2((address quoteEngine,address swapExecutor) routeFi,(uint8 kind,address token)[] requests) returns ((uint8 status,uint8 source,uint256 priceUsdMantissa,int32 priceUsdExponent10,uint256 quoteSpotDeviationBps)[] results)',
]);
const fourMemeAbi = parseAbi([
  'function _tokenInfos(address token) view returns (address base,address quote,uint256 template,uint256 totalSupply,uint256 maxOffers,uint256 maxRaising,uint256 launchTime,uint256 offers,uint256 funds,uint256 lastPrice,uint256 K,uint256 T,uint256 status)',
]);
const openFourAbi = parseAbi([
  'function tokens(address token) view returns (uint32 version,address creator,uint256 presetId,address tokenAddress,string name,string symbol,uint256 maxSupply,uint256 saleAmount,uint256 raiseAmount,address quoteAsset,address vault,address curveModule,address tradeModule,address migrateModule,address tokenModule,address customData,uint256 createBlock,bool exists,bool paused,bool antiSniperEnabled)',
]);
const openFourHelperAbi = parseAbi([
  'function getCurveLiquiditySnapshot(address token) view returns ((bool available,uint256 initialQuoteLiquidity,uint256 initialTokenLiquidity,uint256 currentQuoteLiquidity,uint256 currentTokenLiquidity,uint256 remainingForSale,uint256 totalRaised,uint256 lastPrice) snapshot)',
]);
const flapAbi = parseAbi([
  'function getTokenV7(address token) view returns ((uint8 status,uint256 reserve,uint256 circulatingSupply,uint256 price,uint8 tokenVersion,uint256 r,uint256 h,uint256 k,uint256 dexSupplyThresh,address quoteTokenAddress,bool nativeToQuoteSwapEnabled,bytes32 extensionID,uint256 taxRate,address pool,uint256 progress,uint8 lpFeeProfile,uint8 dexId) state)',
]);

const pancakeInfinityAdapterData = parseAbiParameters(
  '(bytes32 poolId, bytes32 venueKey, address poolManager, address currency0, address currency1, address hooks, uint24 fee, int24 tickSpacing, bytes32 parameters, bytes hookData, bytes32 hookDataHash, bool quoteEnabled, bool swapEnabled, uint8 hookStatus, bytes extraData) pool, bool zeroForOne',
);

const uniV4AdapterData = parseAbiParameters(
  '(bytes32 poolId, bytes32 venueKey, address poolManager, address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks, bytes hookData, bytes32 hookDataHash, bool quoteEnabled, bool swapEnabled, uint8 hookStatus, bytes extraData) pool, bool zeroForOne',
);

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function mulDiv(a, b, denominator) {
  if (denominator === 0n) return 0n;
  return (a * b) / denominator;
}

function pow10(exponent) {
  let result = 1n;
  for (let i = 0; i < exponent; i += 1) result *= 10n;
  return result;
}

function sqrtPriceOutPerIn(sqrtPriceX96, decimals0, decimals1, tokenInIsToken0) {
  // 这里复刻合约里的 CL/V4 spot 计算，确认 sqrtPriceX96 的正反向和 decimals 缩放一致。
  const ratioX96 = mulDiv(sqrtPriceX96, sqrtPriceX96, Q96);
  let forward;
  if (decimals0 >= decimals1) {
    forward = mulDiv(ratioX96, ONE_X18 * pow10(decimals0 - decimals1), Q96);
  } else {
    forward = mulDiv(ratioX96, ONE_X18, Q96 * pow10(decimals1 - decimals0));
  }
  if (forward === 0n) return 0n;
  return tokenInIsToken0 ? forward : mulDiv(ONE_X18, ONE_X18, forward);
}

function sameAddress(left, right) {
  return left.toLowerCase() === right.toLowerCase();
}

function nativeBridgeSpotForLeg(leg) {
  const wrap = sameAddress(leg.tokenIn, ZERO_ADDRESS) && sameAddress(leg.tokenOut, WBNB);
  const unwrap = sameAddress(leg.tokenIn, WBNB) && sameAddress(leg.tokenOut, ZERO_ADDRESS);
  return wrap || unwrap ? ONE_X18 : 0n;
}

function runMathVectors() {
  // 数学向量先在本地跑，避免只靠线上池子样本掩盖精度或方向错误。
  const one = Q96;
  assert(sqrtPriceOutPerIn(one, 18, 18, true) === ONE_X18, 'same-decimals forward should be 1e18');
  assert(sqrtPriceOutPerIn(one, 18, 18, false) === ONE_X18, 'same-decimals reverse should be 1e18');
  assert(sqrtPriceOutPerIn(one, 18, 6, true) === ONE_X18 * 10n ** 12n, 'token0 decimals > token1 decimals scaling failed');
  assert(sqrtPriceOutPerIn(one, 6, 18, true) === 10n ** 6n, 'token0 decimals < token1 decimals scaling failed');
  assert(sqrtPriceOutPerIn(one * 2n, 18, 18, true) === 4n * ONE_X18, 'sqrt 2x should produce price 4x');
  assert(sqrtPriceOutPerIn(one * 2n, 18, 18, false) === ONE_X18 / 4n, 'reverse price should be reciprocal');
  assert(
    nativeBridgeSpotForLeg({ tokenIn: ZERO_ADDRESS, tokenOut: WBNB }) === ONE_X18,
    'native bridge wrap should be 1e18',
  );
  assert(
    nativeBridgeSpotForLeg({ tokenIn: WBNB, tokenOut: ZERO_ADDRESS }) === ONE_X18,
    'native bridge unwrap should be 1e18',
  );
  assert(
    nativeBridgeSpotForLeg({ tokenIn: WBNB, tokenOut: '0x1111111111111111111111111111111111111111' }) === 0n,
    'native bridge must reject non WBNB/native pairs',
  );
  assert(mulDiv(1n, 1n, 0n) === 0n, 'denominator zero should return 0');
  console.log('math vectors: ok');
}

function compileContract() {
  // 验证脚本固定使用线上部署口径：Solidity 0.8.34 + optimizer runs 200 + viaIR。
  const source = fs.readFileSync(CONTRACT_FILE, 'utf8');
  const input = {
    language: 'Solidity',
    sources: { 'ca/bsc/Handler.sol': { content: source } },
    settings: {
      optimizer: { enabled: true, runs: 200 },
      viaIR: true,
      metadata: { appendCBOR: false },
      outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object', 'evm.deployedBytecode.object'] } },
    },
  };
  const out = execFileSync('cmd.exe', ['/c', 'npx solc@0.8.34 --standard-json'], {
    input: JSON.stringify(input),
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  const json = JSON.parse(out.slice(out.indexOf('{')));
  for (const entry of json.errors || []) {
    const line = entry.formattedMessage || entry.message;
    if (entry.severity === 'error') throw new Error(line);
    console.warn(line);
  }
  const compiled = json.contracts['ca/bsc/Handler.sol'].Handler;
  console.log(
    `compile: ok, bytecode bytes=${compiled.evm.bytecode.object.length / 2}, runtime bytes=${
      compiled.evm.deployedBytecode.object.length / 2
    }`,
  );
  return compiled;
}

async function call(client, to, abi, functionName, args = []) {
  const data = encodeFunctionData({ abi, functionName, args });
  const result = await client.call({ to, data });
  return decodeFunctionResult({ abi, functionName, data: result.data });
}

async function readBnbUsdX18(client) {
  const decimals = await call(client, BNB_USD_ORACLE, oracleAbi, 'decimals');
  const [, answer, , updatedAt, answeredInRound] = await call(client, BNB_USD_ORACLE, oracleAbi, 'latestRoundData');
  assert(answer > 0n, 'BNB/USD oracle answer is not positive');
  assert(answeredInRound > 0n && updatedAt > 0n, 'BNB/USD oracle metadata invalid');
  return decimals <= 18 ? answer * pow10(Number(18 - decimals)) : answer / pow10(Number(decimals - 18));
}

async function readDecimals(client, token) {
  if (token.toLowerCase() === '0x0000000000000000000000000000000000000000') return 18;
  const value = await call(client, token, erc20Abi, 'decimals');
  return Number(value);
}

async function quoteRoute(client, token) {
  const bnbUsdX18 = await readBnbUsdX18(client);
  const amountIn = mulDiv(DEFAULT_PROBE_USD_X18, ONE_X18, bnbUsdX18);
  const params = {
    tokenIn: WBNB,
    tokenOut: token,
    amountIn,
    amountOut: 0n,
    feeMode: 0,
  };
  const data = encodeFunctionData({
    abi: quoteEngineAbi,
    functionName: 'quoteBestExactInput',
    args: [params, DEFAULT_SLIPPAGE_BPS],
  });
  const result = await client.call({ to: QUOTE_ENGINE, data });
  const quote = decodeFunctionResult({ abi: quoteEngineAbi, functionName: 'quoteBestExactInput', data: result.data });
  assert(quote.ok, `QuoteEngine returned not ok: ${quote.reason}`);
  return { quote, bnbUsdX18 };
}

async function spotForLeg(client, leg) {
  if (leg.protocolType === PROTOCOL_NATIVE_BRIDGE) return nativeBridgeSpotForLeg(leg);

  if (leg.protocolType === PROTOCOL_CUSTOM_ROUTER) {
    throw new Error('script spot validation does not support protocolType 3 CUSTOM_ROUTER');
  }

  if (leg.protocolType === 0) {
    const [token0, token1, reserves] = await Promise.all([
      call(client, leg.pool, v2Abi, 'token0'),
      call(client, leg.pool, v2Abi, 'token1'),
      call(client, leg.pool, v2Abi, 'getReserves'),
    ]);
    const decimalsIn = await readDecimals(client, leg.tokenIn);
    const decimalsOut = await readDecimals(client, leg.tokenOut);
    const tokenInIs0 = leg.tokenIn.toLowerCase() === token0.toLowerCase();
    const reserveIn = tokenInIs0 ? reserves[0] : reserves[1];
    const reserveOut = tokenInIs0 ? reserves[1] : reserves[0];
    assert(
      tokenInIs0 || leg.tokenIn.toLowerCase() === token1.toLowerCase(),
      `V2 tokenIn ${leg.tokenIn} does not match pool tokens`,
    );
    if (decimalsIn >= decimalsOut) return mulDiv(reserveOut, ONE_X18 * pow10(decimalsIn - decimalsOut), reserveIn);
    return mulDiv(reserveOut, ONE_X18, reserveIn * pow10(decimalsOut - decimalsIn));
  }

  if (leg.protocolType === 1) {
    const [token0, token1, slot0, liquidity] = await Promise.all([
      call(client, leg.pool, v3Abi, 'token0'),
      call(client, leg.pool, v3Abi, 'token1'),
      call(client, leg.pool, v3Abi, 'slot0'),
      call(client, leg.pool, v3Abi, 'liquidity'),
    ]);
    assert(liquidity > 0n, 'V3 liquidity is zero');
    const decimals0 = await readDecimals(client, token0);
    const decimals1 = await readDecimals(client, token1);
    return sqrtPriceOutPerIn(slot0[0], decimals0, decimals1, leg.tokenIn.toLowerCase() === token0.toLowerCase());
  }

  if (leg.protocolType === 2 || leg.protocolType === 4) {
    const [pool] = decodeAbiParameters(leg.protocolType === 2 ? pancakeInfinityAdapterData : uniV4AdapterData, leg.adapterData);
    assert(pool.quoteEnabled && pool.swapEnabled, 'V4-like pool quote/swap disabled');
    const stateReader = leg.protocolType === 2 ? pool.poolManager : UNISWAP_V4_STATE_VIEW;
    const [slot0, liquidity] = await Promise.all([
      call(client, stateReader, v4StateAbi, 'getSlot0', [pool.poolId]),
      call(client, stateReader, v4StateAbi, 'getLiquidity', [pool.poolId]),
    ]);
    assert(liquidity > 0n, 'V4-like liquidity is zero');
    const decimals0 = await readDecimals(client, pool.currency0);
    const decimals1 = await readDecimals(client, pool.currency1);
    return sqrtPriceOutPerIn(slot0[0], decimals0, decimals1, leg.tokenIn.toLowerCase() === pool.currency0.toLowerCase());
  }

  throw new Error(`script spot validation does not support protocolType ${leg.protocolType}`);
}

async function validateRouteSpot(token, compiled) {
  // 用 QuoteEngine route + 池状态本地复刻合约 RouteFi 分支，再和 GeckoTerminal 做展示级偏差检查。
  const client = createPublicClient({ chain: bsc, transport: http(BSC_RPC_URL) });
  const { quote, bnbUsdX18 } = await quoteRoute(client, token);
  let anchorToTokenX18 = ONE_X18;
  for (const [index, leg] of quote.route.legs.entries()) {
    console.log(`route leg ${index}: protocolType=${leg.protocolType} venueKey=${leg.venueKey}`);
    const outPerIn = await spotForLeg(client, leg);
    anchorToTokenX18 = mulDiv(anchorToTokenX18, outPerIn, ONE_X18);
  }
  const spotUsdX18 = mulDiv(bnbUsdX18, ONE_X18, anchorToTokenX18);
  console.log(`route legs: ${quote.route.legs.length}`);
  console.log(`local RouteFi spot USD X18: ${spotUsdX18}`);
  await printGeckoTerminalComparison(token, spotUsdX18);
  const internalSamples = await validateHandlerRuntime(client, token, compiled.evm.deployedBytecode.object);

  if (HANDLER_ADDRESS) {
    const requests = [
      { kind: 0, token },
      ...INTERNAL_PRICE_SAMPLES.map((sample) => ({ kind: sample.kind, token: sample.token })),
    ];
    const [prices, scientificPrices] = await Promise.all([
      call(client, HANDLER_ADDRESS, handlerAbi, 'getTokenPrices', [ROUTEFI_CONTRACTS, requests]),
      call(client, HANDLER_ADDRESS, handlerAbi, 'getTokenPricesV2', [ROUTEFI_CONTRACTS, requests]),
    ]);
    assert(prices[0] > 0n, 'deployed Handler RouteFi price returned zero');
    const routeFiScientificPrice = scientificPrices[0];
    const routeFiStatus = routeFiScientificPrice.status ?? routeFiScientificPrice[0];
    const routeFiMantissa = routeFiScientificPrice.priceUsdMantissa ?? routeFiScientificPrice[2];
    assert(routeFiStatus === 1, `deployed Handler V2 RouteFi price status is ${routeFiStatus}`);
    assert(routeFiMantissa > 0n, 'deployed Handler V2 RouteFi price mantissa returned zero');
    console.log(`handler price USD X18: ${prices[0]}`);
    console.log(
      `handler V2 RouteFi price: mantissa=${routeFiMantissa} exponent10=${
        routeFiScientificPrice.priceUsdExponent10 ?? routeFiScientificPrice[3]
      }`,
    );
    assertInternalHandlerPrices(prices, 1, internalSamples, 'deployed Handler');
  } else {
    console.log('handler price skipped: set PRICE_HANDLER_ADDRESS to compare deployed contract');
  }
}

async function validateHandlerRuntime(client, token, runtimeObject) {
  // 直接执行编译后的 Handler runtime，避免只复刻算法而漏掉 EVM 调用方式问题。
  const testHandler = '0x1000000000000000000000000000000000000001';
  const internalSamples = await Promise.all(INTERNAL_PRICE_SAMPLES.map((sample) => readInternalPriceSample(client, sample)));
  const data = encodeFunctionData({
    abi: handlerAbi,
    functionName: 'getTokenPrices',
    args: [ROUTEFI_CONTRACTS, [
      { kind: 0, token: WBNB },
      { kind: 0, token },
      ...INTERNAL_PRICE_SAMPLES.map((sample) => ({ kind: sample.kind, token: sample.token })),
    ]],
  });
  const result = await client.call({
    to: testHandler,
    data,
    stateOverride: [{ address: testHandler, code: `0x${runtimeObject}` }],
  });
  const prices = decodeFunctionResult({ abi: handlerAbi, functionName: 'getTokenPrices', data: result.data });
  assert(prices[0] > 0n, 'Handler runtime WBNB price returned zero');
  assert(prices[1] > 0n, 'Handler runtime RouteFi token price returned zero');
  console.log(`handler runtime WBNB USD X18: ${prices[0]}`);
  console.log(`handler runtime RouteFi USD X18: ${prices[1]}`);

  assertInternalHandlerPrices(prices, 2, internalSamples, 'Handler runtime');
  return internalSamples;
}

function assertInternalHandlerPrices(prices, offset, internalSamples, sourceLabel) {
  for (const [index, sample] of internalSamples.entries()) {
    const handlerPrice = prices[index + offset];
    assert(handlerPrice > 0n, `${sourceLabel} ${sample.label} price returned zero`);
    assert(handlerPrice !== sample.rawPriceX18, `${sourceLabel} ${sample.label} returned raw quote price as USD`);
    const diffBps = absDiffBps(handlerPrice, sample.expectedUsdX18);
    assert(diffBps <= 1n, `${sourceLabel} ${sample.label} USD conversion deviated by ${diffBps} bps`);
    console.log(
      `${sourceLabel} ${sample.label} raw quote X18=${sample.rawPriceX18} quote=${sample.quoteToken} expected USD X18=${sample.expectedUsdX18} handler USD X18=${handlerPrice}`,
    );
  }
}

async function readInternalPriceSample(client, sample) {
  let rawPriceX18;
  let quoteToken;

  if (sample.kind === 1) {
    const tokenInfo = await call(client, FOURMEME, fourMemeAbi, '_tokenInfos', [sample.token]);
    quoteToken = tupleField(tokenInfo, 'quote', 1);
    rawPriceX18 = tupleField(tokenInfo, 'lastPrice', 9);
  } else if (sample.kind === 2) {
    const [tokenInfo, snapshot] = await Promise.all([
      call(client, OPENFOUR, openFourAbi, 'tokens', [sample.token]),
      call(client, OPENFOUR_HELPER, openFourHelperAbi, 'getCurveLiquiditySnapshot', [sample.token]),
    ]);
    assert(tupleField(tokenInfo, 'exists', 17), `${sample.label} sample does not exist`);
    assert(tupleField(snapshot, 'available', 0), `${sample.label} sample snapshot is unavailable`);
    quoteToken = tupleField(tokenInfo, 'quoteAsset', 9);
    rawPriceX18 = tupleField(snapshot, 'lastPrice', 7);
  } else if (sample.kind === 3) {
    const state = await call(client, FLAP, flapAbi, 'getTokenV7', [sample.token]);
    quoteToken = tupleField(state, 'quoteTokenAddress', 9);
    rawPriceX18 = tupleField(state, 'price', 3);
  } else {
    throw new Error(`unsupported internal price kind ${sample.kind}`);
  }

  assert(typeof rawPriceX18 === 'bigint' && rawPriceX18 > 0n, `${sample.label} raw price is zero`);
  assert(
    sameAddress(quoteToken, ZERO_ADDRESS) || sameAddress(quoteToken, WBNB),
    `${sample.label} regression sample quote token is not native BNB/WBNB: ${quoteToken}`,
  );
  const bnbUsdX18 = await readBnbUsdX18(client);
  return {
    ...sample,
    rawPriceX18,
    quoteToken,
    expectedUsdX18: mulDiv(rawPriceX18, bnbUsdX18, ONE_X18),
  };
}

function tupleField(value, name, index) {
  return value?.[name] ?? value?.[index];
}

async function printGeckoTerminalComparison(token, spotUsdX18) {
  try {
    const url = `https://api.geckoterminal.com/api/v2/simple/networks/bsc/token_price/${token.toLowerCase()}`;
    const response = await fetch(url, { headers: { accept: 'application/json' } });
    if (!response.ok) {
      console.log(`GeckoTerminal skipped: HTTP ${response.status}`);
      return;
    }
    const payload = await response.json();
    const value = payload?.data?.attributes?.token_prices?.[token.toLowerCase()];
    if (!value) {
      console.log('GeckoTerminal skipped: token price missing');
      return;
    }
    const geckoX18 = decimalStringToX18(value);
    const diffBps = absDiffBps(spotUsdX18, geckoX18);
    console.log(`GeckoTerminal USD X18: ${geckoX18}`);
    console.log(`spot vs GeckoTerminal deviation bps: ${diffBps}`);
  } catch (error) {
    console.log(`GeckoTerminal skipped: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function decimalStringToX18(value) {
  const [whole, fraction = ''] = String(value).split('.');
  const padded = `${fraction}000000000000000000`.slice(0, 18);
  return BigInt(whole || '0') * ONE_X18 + BigInt(padded || '0');
}

function absDiffBps(a, b) {
  if (a === 0n && b === 0n) return 0n;
  const max = a > b ? a : b;
  const diff = a > b ? a - b : b - a;
  return mulDiv(diff, 10000n, max);
}

async function main() {
  const compiled = compileContract();
  runMathVectors();
  await validateRouteSpot(DEFAULT_TOKEN_ARG, compiled);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
