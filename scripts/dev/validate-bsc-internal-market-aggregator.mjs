import { readFile } from 'node:fs/promises';
import process from 'node:process';
import {
  createPublicClient,
  encodeAbiParameters,
  getAddress,
  http,
  isAddress,
  parseAbi,
} from 'viem';
import { bsc } from 'viem/chains';

const FIXED_BLOCK = 115_908_078n;
const EXPECTED_BLOCK_HASH = '0xa612992379da20c96d58f3c18c932a3d96c469e21536c7e8e32e41ddbc6221cb';
const RPC_URLS = [
  'https://bsc-dataseed.bnbchain.org',
  'https://bsc-dataseed.binance.org',
];
const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
const ZERO_BYTES32 = `0x${'00'.repeat(32)}`;
const WBNB = '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c';
const QUOTE_ENGINE = '0xD50E39f91DBEB9C0b017DB359F3497A23E841BE2';
const SWAP_EXECUTOR = '0xfAD2FA47f00398223e47c8c3c3b9737bAea34C8F';
const INTERNAL_ADAPTER = '0x720C2f2bB38844081B08DCFBCE70DBB3DC777323';
const INTERNAL_PROTOCOL_TYPE = 7;
const SLIPPAGE_BPS = 100;

const COMMON_TOKENS = [
  { symbol: 'BNB', address: ZERO_ADDRESS, decimals: 18 },
  { symbol: 'WBNB', address: WBNB, decimals: 18 },
  { symbol: 'ETH', address: '0x2170Ed0880ac9A755fd29B2688956BD959F933F8', decimals: 18 },
  { symbol: 'USDT', address: '0x55d398326f99059ff775485246999027b3197955', decimals: 18 },
  { symbol: 'USDC', address: '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d', decimals: 18 },
  { symbol: 'USD1', address: '0x8d0d000ee44948fc98c9b98a4fa4921476f08b0d', decimals: 18 },
  { symbol: 'FIST', address: '0xc9882def23bc42d53895b8361d0b1edc7570bc6a', decimals: 6 },
].map((token) => ({ ...token, address: getAddress(token.address) }));

const VENUES = {
  fourmeme: '0x1194109d37095eec9216da62c7ee832726559c50d371c709efddaba80a1cb0a8',
  openfour: '0x73400a1b8d142e50760f0154ae7cf6d3738ba0e0f7449d6f1a1e520d19c36b5b',
  flap: '0x201cecf05815d0e6dddbb4ce6128a3b982527e622bf5b026a7e1a5db3ec5e71a',
  cheese: '0x631cbfeb5774c37aa168cdcdbc162bff73e1e58d79286f9b669f7802316afa77',
};

const SAMPLES = [
  { id: 'fourmeme-nvdab', kind: 'fourmeme', token: '0x21eE0d0262C1255F23D3138aA7Dec6551948fFFF' },
  { id: 'cheese', kind: 'cheese', token: '0xC1ECb71022d432f2DAdF40851784769491df6666' },
  { id: 'fourmeme-usdt', kind: 'fourmeme', token: '0xaa9a88884b7C743DBe8BD6337d230bd89aCF4444' },
  { id: 'flap', kind: 'flap', token: '0x324DCF77801ACe7a3449417946398F0D33a97777' },
  { id: 'openfour', kind: 'openfour', token: '0x8ac3cb3497731272dfbd5ca7b7f8cfde8eeaffff' },
].map((sample) => ({ ...sample, token: getAddress(sample.token) }));

const OFFICIAL_CONTRACTS = {
  fourmeme: getAddress('0x5c952063c7fc8610ffdb798152d69f0b9550762b'),
  openfour: getAddress('0xebe7b6c1089d9f72ad07f34e36d898e44e5e27f3'),
  flap: getAddress('0xe2ce6ab80874fa9fa2aae65d277dd6b8e65c9de0'),
  cheese: getAddress('0xD9CcE715619fA9082d21375B6B37A3a0d99138F4'),
};

const FOURMEME_RUNTIME_ABI = parseAbi([
  'function _tokenInfos(address) view returns (address base, address quote, uint256 template, uint256 totalSupply, uint256 maxOffers, uint256 maxRaising, uint256 launchTime, uint256 offers, uint256 funds, uint256 lastPrice, uint256 K, uint256 T, uint256 status)',
]);
const OPENFOUR_RUNTIME_ABI = parseAbi([
  'function tokens(address token_) view returns (uint32 version, address creator, uint256 presetId, address token, string name, string symbol, uint256 maxSupply, uint256 saleAmount, uint256 raiseAmount, address quoteAsset, address vault, address curveModule, address tradeModule, address migrateModule, address tokenModule, address customData, uint256 createBlock, bool exists, bool paused, bool antiSniperEnabled)',
]);
const FLAP_RUNTIME_ABI = parseAbi([
  'function getTokenV8Safe(address) view returns ((uint8 status, uint256 reserve, uint256 circulatingSupply, uint256 price, uint8 tokenVersion, uint256 r, uint256 h, uint256 k, uint256 dexSupplyThresh, address quoteTokenAddress, bool nativeToQuoteSwapEnabled, bytes32 extensionID, uint256 buyTaxRate, uint256 sellTaxRate, address pool, uint256 progress, uint8 lpFeeProfile, uint8 dexId) state)',
]);
const CHEESE_RUNTIME_ABI = parseAbi([
  'function getBondingCurvePoolByToken(address token) view returns ((uint256 index, address owner, address token, address quoteToken, address fundManager, address router, uint256 initialBase, uint256 initialQuote, uint256 totalSellingBase, uint256 reserveBase, uint256 reserveQuote, uint8 state, uint256 listedAt, uint8 tokenType, address vault, address vaultFactory, string poolDetails) pool)',
]);

function field(value, name, index) {
  return value && typeof value === 'object' && name in value ? value[name] : value?.[index];
}

function sameAddress(left, right) {
  return String(left).toLowerCase() === String(right).toLowerCase();
}

function normalizeLeg(value) {
  return {
    protocolType: Number(field(value, 'protocolType', 0)),
    venueKey: field(value, 'venueKey', 1),
    adapter: getAddress(field(value, 'adapter', 2)),
    tokenIn: getAddress(field(value, 'tokenIn', 3)),
    tokenOut: getAddress(field(value, 'tokenOut', 4)),
    pool: getAddress(field(value, 'pool', 5)),
    fee: Number(field(value, 'fee', 6)),
    adapterData: field(value, 'adapterData', 7),
    poolHops: Number(field(value, 'poolHops', 8)),
  };
}

function normalizeRoute(value) {
  return {
    legs: [...field(value, 'legs', 0)].map(normalizeLeg),
    poolHopCount: Number(field(value, 'poolHopCount', 1)),
    routeHash: field(value, 'routeHash', 2),
  };
}

function normalizeQuote(value) {
  return {
    ok: Boolean(field(value, 'ok', 0)),
    route: normalizeRoute(field(value, 'route', 1)),
    amountIn: BigInt(field(value, 'amountIn', 2)),
    amountOut: BigInt(field(value, 'amountOut', 3)),
    amountOutMin: BigInt(field(value, 'amountOutMin', 4)),
    requiredAmountIn: BigInt(field(value, 'requiredAmountIn', 5)),
    maxAmountIn: BigInt(field(value, 'maxAmountIn', 6)),
    feeAmount: BigInt(field(value, 'feeAmount', 7)),
    feeToken: getAddress(field(value, 'feeToken', 8)),
    candidateCount: BigInt(field(value, 'candidateCount', 9)),
    failedCandidateCount: BigInt(field(value, 'failedCandidateCount', 10)),
    reason: field(value, 'reason', 11),
  };
}

function amountFor(token) {
  if (sameAddress(token.address, ZERO_ADDRESS)) return 10n ** 15n;
  return 10n ** BigInt(token.decimals);
}

function tokenForAddress(address, symbol) {
  const common = COMMON_TOKENS.find((token) => sameAddress(token.address, address));
  return {
    symbol,
    address: getAddress(address),
    decimals: common?.decimals ?? 18,
  };
}

function adapterData(kind) {
  return kind === 'openfour'
    ? encodeAbiParameters([{ type: 'uint256' }, { type: 'bytes' }], [0n, '0x'])
    : '0x';
}

async function readRuntime(client, sample, blockNumber) {
  const common = { blockNumber };
  if (sample.kind === 'fourmeme') {
    const value = await client.readContract({
      ...common,
      address: OFFICIAL_CONTRACTS.fourmeme,
      abi: FOURMEME_RUNTIME_ABI,
      functionName: '_tokenInfos',
      args: [sample.token],
    });
    if (BigInt(field(value, 'template', 2)) === 65_536n) throw new Error(`${sample.id}: migrated`);
    return getAddress(field(value, 'quote', 1));
  }
  if (sample.kind === 'openfour') {
    const value = await client.readContract({
      ...common,
      address: OFFICIAL_CONTRACTS.openfour,
      abi: OPENFOUR_RUNTIME_ABI,
      functionName: 'tokens',
      args: [sample.token],
    });
    if (!field(value, 'exists', 17) || field(value, 'paused', 18)) throw new Error(`${sample.id}: unavailable`);
    if (field(value, 'antiSniperEnabled', 19)) throw new Error(`${sample.id}: proof required`);
    return getAddress(field(value, 'quoteAsset', 9));
  }
  if (sample.kind === 'flap') {
    const value = await client.readContract({
      ...common,
      address: OFFICIAL_CONTRACTS.flap,
      abi: FLAP_RUNTIME_ABI,
      functionName: 'getTokenV8Safe',
      args: [sample.token],
    });
    if (Number(field(value, 'status', 0)) !== 1) throw new Error(`${sample.id}: unavailable`);
    return getAddress(field(value, 'quoteTokenAddress', 9));
  }
  const value = await client.readContract({
    ...common,
    address: OFFICIAL_CONTRACTS.cheese,
    abi: CHEESE_RUNTIME_ABI,
    functionName: 'getBondingCurvePoolByToken',
    args: [sample.token],
  });
  if (!sameAddress(field(value, 'token', 2), sample.token) || Number(field(value, 'state', 11)) !== 0) {
    throw new Error(`${sample.id}: unavailable`);
  }
  return getAddress(field(value, 'quoteToken', 3));
}

function validateRoute(route, testCase) {
  if (!route.legs.length) throw new Error(`${testCase.id}: empty route`);
  const internalLegs = route.legs.filter((leg) => leg.protocolType === INTERNAL_PROTOCOL_TYPE);
  if (internalLegs.length !== 1) throw new Error(`${testCase.id}: internal leg count`);
  const internalIndex = testCase.direction === 'sell' ? 0 : route.legs.length - 1;
  const internal = route.legs[internalIndex];
  const expectedInternalInput = testCase.direction === 'sell'
    ? testCase.sample.token
    : testCase.settlementToken;
  const expectedInternalOutput = testCase.direction === 'sell'
    ? testCase.settlementToken
    : testCase.sample.token;
  if (
    internal !== internalLegs[0]
    || !sameAddress(internal.adapter, INTERNAL_ADAPTER)
    || !sameAddress(internal.tokenIn, expectedInternalInput)
    || !sameAddress(internal.tokenOut, expectedInternalOutput)
    || !sameAddress(internal.pool, testCase.sample.token)
    || internal.venueKey.toLowerCase() !== VENUES[testCase.sample.kind]
    || internal.fee !== 0
    || internal.poolHops !== 1
  ) throw new Error(`${testCase.id}: internal leg mismatch`);
  const hops = route.legs.reduce((sum, leg) => sum + leg.poolHops, 0);
  if (hops !== route.poolHopCount) throw new Error(`${testCase.id}: hop count mismatch`);
  for (let index = 0; index < route.legs.length - 1; index += 1) {
    if (!sameAddress(route.legs[index].tokenOut, route.legs[index + 1].tokenIn)) {
      throw new Error(`${testCase.id}: disconnected route`);
    }
  }
  if (!sameAddress(route.legs[0].tokenIn, testCase.routeInputToken)) {
    throw new Error(`${testCase.id}: route input mismatch`);
  }
  if (!sameAddress(route.legs[route.legs.length - 1].tokenOut, testCase.routeOutputToken)) {
    throw new Error(`${testCase.id}: route output mismatch`);
  }
}

async function quoteCase(client, quoteAbi, testCase, blockNumber) {
  const amountIn = amountFor(testCase.inputToken);
  const params = {
    tokenIn: sameAddress(testCase.inputToken.address, ZERO_ADDRESS) ? ZERO_ADDRESS : testCase.inputToken.address,
    tokenOut: sameAddress(testCase.outputToken.address, ZERO_ADDRESS) ? ZERO_ADDRESS : testCase.outputToken.address,
    amountIn,
    amountOut: 0n,
    feeMode: 0,
  };
  let ordinaryLegs = [];
  let settlementAmountIn = amountIn;
  if (testCase.direction === 'buy' && !testCase.direct) {
    const discovery = normalizeQuote(await client.readContract({
      address: QUOTE_ENGINE,
      abi: quoteAbi,
      functionName: 'quoteBestExactInput',
      args: [{ ...params, tokenOut: testCase.settlementToken }, SLIPPAGE_BPS],
      blockNumber,
    }));
    if (!discovery.ok || discovery.amountOut <= 0n || !discovery.route.legs.length) {
      throw new Error(`${testCase.id}: ordinary route discovery failed (${discovery.reason})`);
    }
    if (discovery.route.legs.some((leg) => leg.protocolType === INTERNAL_PROTOCOL_TYPE)) {
      throw new Error(`${testCase.id}: discovery unexpectedly contains internal leg`);
    }
    ordinaryLegs = discovery.route.legs;
    settlementAmountIn = discovery.amountOut;
  }
  const internalLeg = {
    protocolType: INTERNAL_PROTOCOL_TYPE,
    venueKey: VENUES[testCase.sample.kind],
    adapter: INTERNAL_ADAPTER,
    tokenIn: testCase.direction === 'sell' ? testCase.sample.token : testCase.settlementToken,
    tokenOut: testCase.direction === 'sell' ? testCase.settlementToken : testCase.sample.token,
    pool: testCase.sample.token,
    fee: 0,
    adapterData: adapterData(testCase.sample.kind),
    poolHops: 1,
  };
  if (testCase.direction === 'sell' && !testCase.direct) {
    const internalUnhashedRoute = {
      legs: [internalLeg],
      poolHopCount: 1,
      routeHash: ZERO_BYTES32,
    };
    const internalRouteHash = await client.readContract({
      address: QUOTE_ENGINE,
      abi: quoteAbi,
      functionName: 'hashRoute',
      args: [internalUnhashedRoute],
      blockNumber,
    });
    const internalRoute = { ...internalUnhashedRoute, routeHash: internalRouteHash };
    validateRoute(internalRoute, {
      ...testCase,
      id: `${testCase.id}:internal-stage`,
      routeOutputToken: testCase.settlementToken,
    });
    const internalQuote = normalizeQuote(await client.readContract({
      address: QUOTE_ENGINE,
      abi: quoteAbi,
      functionName: 'quoteRouteExactInput',
      args: [{
        tokenIn: testCase.sample.token,
        tokenOut: testCase.settlementToken,
        amountIn,
        amountOut: 0n,
        feeMode: 0,
      }, internalRoute, SLIPPAGE_BPS],
      blockNumber,
    }));
    if (!internalQuote.ok || internalQuote.amountIn !== amountIn || internalQuote.amountOut <= 0n) {
      throw new Error(`${testCase.id}: internal sell quote failed (${internalQuote.reason})`);
    }
    settlementAmountIn = internalQuote.amountOut;
    const discovery = normalizeQuote(await client.readContract({
      address: QUOTE_ENGINE,
      abi: quoteAbi,
      functionName: 'quoteBestExactInput',
      args: [{
        tokenIn: testCase.settlementToken,
        tokenOut: params.tokenOut,
        amountIn: settlementAmountIn,
        amountOut: 0n,
        feeMode: 0,
      }, SLIPPAGE_BPS],
      blockNumber,
    }));
    if (!discovery.ok || discovery.amountIn !== settlementAmountIn || discovery.amountOut <= 0n || !discovery.route.legs.length) {
      throw new Error(`${testCase.id}: ordinary sell route discovery failed (${discovery.reason})`);
    }
    if (discovery.route.legs.some((leg) => leg.protocolType === INTERNAL_PROTOCOL_TYPE)) {
      throw new Error(`${testCase.id}: sell discovery unexpectedly contains internal leg`);
    }
    ordinaryLegs = discovery.route.legs;
  }
  const legs = testCase.direction === 'sell'
    ? [internalLeg, ...ordinaryLegs]
    : [...ordinaryLegs, internalLeg];
  const unhashedRoute = {
    legs,
    poolHopCount: legs.reduce((sum, leg) => sum + leg.poolHops, 0),
    routeHash: ZERO_BYTES32,
  };
  const routeHash = await client.readContract({
    address: QUOTE_ENGINE,
    abi: quoteAbi,
    functionName: 'hashRoute',
    args: [unhashedRoute],
    blockNumber,
  });
  const route = { ...unhashedRoute, routeHash };
  validateRoute(route, testCase);
  const quote = normalizeQuote(await client.readContract({
    address: QUOTE_ENGINE,
    abi: quoteAbi,
    functionName: 'quoteRouteExactInput',
    args: [params, route, SLIPPAGE_BPS],
    blockNumber,
  }));
  validateRoute(quote.route, testCase);
  if (
    !quote.ok
    || quote.reason.toLowerCase() !== ZERO_BYTES32
    || quote.amountIn !== amountIn
    || quote.amountOut <= 0n
    || quote.route.routeHash.toLowerCase() !== routeHash.toLowerCase()
    || !isAddress(quote.feeToken)
  ) throw new Error(`${testCase.id}: fixed route quote invalid (${quote.reason})`);
  if (testCase.direction === 'sell' && testCase.direct) settlementAmountIn = quote.amountOut;
  const rawMin = quote.amountOut * 9_000n / 10_000n;
  const localMin = quote.amountOut * 9_900n / 10_000n;
  if (quote.amountOutMin !== rawMin || localMin === quote.amountOutMin) {
    throw new Error(`${testCase.id}: raw/local amountOutMin semantics changed`);
  }
  return {
    id: testCase.id,
    kind: testCase.sample.kind,
    direction: testCase.direction,
    input: testCase.inputToken.symbol,
    output: testCase.outputToken.symbol,
    inputMode: sameAddress(testCase.inputToken.address, ZERO_ADDRESS) ? 'native-zero-param/wbnb-route' : 'erc20',
    branch: ordinaryLegs.length
      ? testCase.direction === 'sell' ? 'internal+ordinary' : 'ordinary+internal'
      : 'direct-internal',
    actualRaisedToken: testCase.actualRaisedToken,
    settlementToken: testCase.settlementToken,
    routeHash,
    legCount: route.legs.length,
    amountIn,
    amountOut: quote.amountOut,
    rawAmountOutMin: quote.amountOutMin,
    localAmountOutMin: localMin,
    feeAmount: quote.feeAmount,
    feeToken: quote.feeToken,
    settlementAmountIn,
  };
}

function stable(value) {
  return JSON.stringify(value, (_key, item) => typeof item === 'bigint' ? item.toString() : item);
}

async function validateNode(rpcUrl, quoteAbi, validationBlock) {
  const client = createPublicClient({
    chain: bsc,
    transport: http(rpcUrl, { retryCount: 1, timeout: 45_000 }),
  });
  const block = await client.getBlock({ blockNumber: validationBlock.blockNumber });
  if (block.hash.toLowerCase() !== validationBlock.blockHash.toLowerCase()) {
    throw new Error(`${rpcUrl}: fixed block hash mismatch (${block.hash})`);
  }
  const runtime = new Map();
  for (const sample of SAMPLES) {
    runtime.set(sample.id, await readRuntime(client, sample, validationBlock.blockNumber));
  }
  const cheese = SAMPLES.find((sample) => sample.kind === 'cheese');
  const cases = COMMON_TOKENS.map((inputToken) => ({
    direction: 'buy',
    sample: cheese,
    inputToken,
    outputToken: tokenForAddress(cheese.token, cheese.id),
  }));
  for (const kind of ['fourmeme', 'openfour', 'flap']) {
    const sample = SAMPLES.find((item) => item.kind === kind);
    cases.push({
      direction: 'buy',
      sample,
      inputToken: COMMON_TOKENS.find((token) => token.symbol === 'USDT'),
      outputToken: sample ? tokenForAddress(sample.token, sample.id) : undefined,
    });
  }
  for (const sample of SAMPLES) {
    const actualRaisedToken = runtime.get(sample.id);
    cases.push({
      direction: 'buy',
      sample,
      inputToken: {
        symbol: `${sample.id}:actual-raised`,
        address: actualRaisedToken,
        decimals: 18,
      },
      outputToken: tokenForAddress(sample.token, sample.id),
    });
    cases.push({
      direction: 'sell',
      sample,
      inputToken: tokenForAddress(sample.token, sample.id),
      outputToken: tokenForAddress(actualRaisedToken, `${sample.id}:actual-raised`),
    });
    cases.push({
      direction: 'sell',
      sample,
      inputToken: tokenForAddress(sample.token, sample.id),
      outputToken: COMMON_TOKENS.find((token) => token.symbol === 'USDT'),
    });
  }
  const normalizedCases = cases.map(({ direction, sample, inputToken, outputToken }, index) => {
    if (!sample || !inputToken || !outputToken) throw new Error('smoke fixture is incomplete');
    const actualRaisedToken = runtime.get(sample.id);
    const settlementToken = sameAddress(actualRaisedToken, ZERO_ADDRESS) ? WBNB : actualRaisedToken;
    const routeInputToken = sameAddress(inputToken.address, ZERO_ADDRESS) ? WBNB : inputToken.address;
    const routeOutputToken = sameAddress(outputToken.address, ZERO_ADDRESS) ? WBNB : outputToken.address;
    const directBoundary = direction === 'sell' ? routeOutputToken : routeInputToken;
    return {
      id: `${String(index + 1).padStart(2, '0')}:${inputToken.symbol}->${outputToken.symbol}`,
      direction,
      sample,
      inputToken,
      outputToken,
      actualRaisedToken,
      settlementToken,
      routeInputToken,
      routeOutputToken,
      direct: sameAddress(directBoundary, settlementToken),
    };
  });
  const results = [];
  for (const testCase of normalizedCases) {
    results.push(await quoteCase(client, quoteAbi, testCase, validationBlock.blockNumber));
  }
  return {
    rpcUrl,
    blockNumber: validationBlock.blockNumber,
    blockHash: block.hash,
    quoteEngine: QUOTE_ENGINE,
    swapExecutor: SWAP_EXECUTOR,
    internalAdapter: INTERNAL_ADAPTER,
    sampleCount: SAMPLES.length,
    caseCount: results.length,
    runtime: Object.fromEntries(runtime),
    results,
  };
}

async function resolveValidationBlock() {
  const clients = RPC_URLS.map((rpcUrl) => createPublicClient({
    chain: bsc,
    transport: http(rpcUrl, { retryCount: 1, timeout: 30_000 }),
  }));
  try {
    await Promise.all(clients.map((client) => client.getBalance({
      address: QUOTE_ENGINE,
      blockNumber: FIXED_BLOCK,
    })));
    return {
      blockNumber: FIXED_BLOCK,
      blockHash: EXPECTED_BLOCK_HASH,
      mode: 'pinned-baseline',
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!/missing trie node|historical state|header not found|state is not available/i.test(message)) throw error;
  }
  const heads = await Promise.all(clients.map((client) => client.getBlockNumber()));
  const candidate = heads.reduce((lowest, current) => current < lowest ? current : lowest) - 20n;
  const blocks = await Promise.all(clients.map((client) => client.getBlock({ blockNumber: candidate })));
  const hashes = new Set(blocks.map((block) => block.hash.toLowerCase()));
  if (hashes.size !== 1) throw new Error(`RPC nodes disagree on recent common block ${candidate}`);
  return {
    blockNumber: candidate,
    blockHash: blocks[0].hash,
    mode: 'recent-common-fallback',
  };
}

async function main() {
  for (const address of [QUOTE_ENGINE, SWAP_EXECUTOR, INTERNAL_ADAPTER]) {
    if (!isAddress(address) || getAddress(address) !== address) throw new Error(`invalid checksum address: ${address}`);
  }
  const quoteAbi = JSON.parse(await readFile(
    new URL('../../docs/references/bsc-internal-market-aggregator/quote-engine-v1.abi.json', import.meta.url),
    'utf8',
  ));
  const validationBlock = await resolveValidationBlock();
  const reports = [];
  for (const rpcUrl of RPC_URLS) {
    reports.push(await validateNode(rpcUrl, quoteAbi, validationBlock));
  }
  const comparable = (report) => ({
    blockNumber: report.blockNumber,
    blockHash: report.blockHash,
    runtime: report.runtime,
    results: report.results,
  });
  if (stable(comparable(reports[0])) !== stable(comparable(reports[1]))) {
    throw new Error('two compatible BSC RPC nodes returned different fixed-block results');
  }
  process.stdout.write(`${stable({
    ok: true,
    readOnly: true,
    writes: 0,
    blockMode: validationBlock.mode,
    blockNumber: validationBlock.blockNumber,
    blockHash: validationBlock.blockHash,
    rpcNodes: RPC_URLS,
    caseCount: reports[0].caseCount,
    results: reports[0].results,
  })}\n`);
}

main().catch((error) => {
  console.error('[bsc-internal-aggregator-smoke] failed');
  console.error(error);
  process.exit(1);
});
