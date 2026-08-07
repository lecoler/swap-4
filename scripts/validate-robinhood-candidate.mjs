import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import {
  decodeFunctionResult,
  encodeFunctionData,
  getAddress,
  keccak256,
} from 'viem';

const CHAIN_ID = 4663;
const CHAIN_ID_HEX = '0x1237';
const PRODUCTION_ORIGIN = 'https://app.muskswap.club';
const SAMPLE_CALLER = '0x1111111111111111111111111111111111111111';
const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
const ZERO_REASON = `0x${'0'.repeat(64)}`;
const DEFAULT_SLIPPAGE_BPS = 100;
const TAX_SAMPLE_WEI = 100_000_000_000_000n;
const MAX_ORACLE_STALE_SECONDS = 86_400n;
const CONFIG_PATH = path.join(
  process.cwd(),
  'src',
  'ecosystems',
  'evm',
  'config',
  'rpc-nodes.json',
);
const REPORT_PATH = path.join(
  process.cwd(),
  '.tmp',
  'robinhood-candidate-validation-latest.json',
);

const allowPendingV4Registration = process.argv.includes('--allow-pending-v4-registration');
const unknownArguments = process.argv.slice(2).filter(
  (argument) => argument !== '--allow-pending-v4-registration',
);
if (unknownArguments.length) {
  throw new Error(`Unknown argument: ${unknownArguments.join(', ')}`);
}

// Robinhood network and token addresses:
// https://docs.robinhood.com/chain/connecting/
// https://docs.robinhood.com/chain/contracts/
// Uniswap deployment addresses:
// https://developers.uniswap.org/docs/protocols/v2/deployments
// https://developers.uniswap.org/docs/protocols/v3/deployments/v3-robinhood-chain-deployments
// https://developers.uniswap.org/docs/protocols/v4/deployments
// RouteFi addresses are user-provided deployments scoped to chain 4663.
const ADDRESSES = {
  weth: getAddress('0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73'),
  usdg: getAddress('0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168'),
  quoteEngine: getAddress('0xB283e38BD52551e9875ECFa29C6DfBA9c2E9a433'),
  swapExecutor: getAddress('0x3a8f6D20505b8E6fA57b30270eBd6dBD0764E46f'),
  v2Factory: getAddress('0x8bcEaA40B9AcdfAedF85AdF4FF01F5Ad6517937f'),
  v2Router: getAddress('0x89e5DB8B5aA49aA85AC63f691524311AEB649eba'),
  v3Factory: getAddress('0x1f7d7550B1b028f7571E69A784071F0205FD2EfA'),
  v3PositionManager: getAddress('0x73991a25C818Bf1f1128dEAaB1492D45638DE0D3'),
  v3SwapRouter: getAddress('0xCaf681a66D020601342297493863E78C959E5cb2'),
  v4PoolManager: getAddress('0x8366a39CC670B4001A1121B8F6A443A643e40951'),
  v4UniversalRouter: getAddress('0x8876789976dEcBfCbBbe364623C63652db8C0904'),
  v4Quoter: getAddress('0x8Dc178eFB8111BB0973Dd9d722ebeFF267c98F94'),
  v4StateView: getAddress('0xF3334192D15450CdD385c8B70e03f9A6bD9E673b'),
  permit2: getAddress('0x000000000022D473030F116dDEE9F6B43aC78BA3'),
  multicall3: getAddress('0xcA11bde05977b3631167028862bE2a173976CA11'),
  // Chainlink Robinhood Mainnet feed directory:
  // https://reference-data-directory.vercel.app/feeds-robinhood-mainnet.json
  ethUsdOracle: getAddress('0x78F3556b67E17Df817D51Ef5a990cDaF09E8d3A9'),
};

const REGRESSION_TOKENS = [
  getAddress('0xc6911796042b15d7Fa4F6CDe69e245DdCd3d9c31'),
  getAddress('0xF8BC08092C06dB6148114DCf82AF881F1085f92b'),
  getAddress('0x8Ff92566f2e81BDd68EDfAa8cde73942A723796b'),
  getAddress('0xf2915d1e3C1B0c769d0c756Ec43F1c1f6c99cD03'),
  getAddress('0x020bfC650A365f8BB26819deAAbF3E21291018b4'),
  getAddress('0x5Cb6F181081301b44905F3ae15419112ecaBd8A6'),
  getAddress('0x45242320DBB855EeA8Fd36804C6487E10E97FCF9'),
  getAddress('0x232CDFc415D10b673845D83Dc02ba2eaBe7e30d1'),
];

// MOW and every user-designated special token are intentionally excluded.
const V4_CANDIDATE_TOKENS = [
  // User-provided LEVCAT V4 sample, verified on Robinhood Blockscout:
  // https://robinhoodchain.blockscout.com/address/0x02C2FaEdb05cc1dDd40738a975f57d217ad33ecc
  getAddress('0x02C2FaEdb05cc1dDd40738a975f57d217ad33ecc'),
  getAddress('0xe934e36A439C94017B64a3FecE66AF12099aBF50'),
  getAddress('0x6245e67affA44a23077f0Ea7f981a8DC743a0c47'),
  getAddress('0x2E8c31162b855A2ffa90F6F8634643Ad6F111e18'),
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

const tokenAbi = [
  { type: 'function', name: 'name', stateMutability: 'view', inputs: [], outputs: [{ type: 'string' }] },
  { type: 'function', name: 'symbol', stateMutability: 'view', inputs: [], outputs: [{ type: 'string' }] },
  { type: 'function', name: 'decimals', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint8' }] },
];
const wethAbi = [
  { type: 'function', name: 'deposit', stateMutability: 'payable', inputs: [], outputs: [] },
  { type: 'function', name: 'withdraw', stateMutability: 'nonpayable', inputs: [{ type: 'uint256' }], outputs: [] },
];
const v2RouterAbi = [
  { type: 'function', name: 'factory', stateMutability: 'view', inputs: [], outputs: [{ type: 'address' }] },
  { type: 'function', name: 'WETH', stateMutability: 'view', inputs: [], outputs: [{ type: 'address' }] },
];
const v3PeripheryAbi = [
  { type: 'function', name: 'factory', stateMutability: 'view', inputs: [], outputs: [{ type: 'address' }] },
  { type: 'function', name: 'WETH9', stateMutability: 'view', inputs: [], outputs: [{ type: 'address' }] },
];
const v3FactoryAbi = [
  {
    type: 'function',
    name: 'feeAmountTickSpacing',
    stateMutability: 'view',
    inputs: [{ type: 'uint24' }],
    outputs: [{ type: 'int24' }],
  },
];
const multicallAbi = [
  { type: 'function', name: 'getChainId', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
];
const oracleAbi = [
  { type: 'function', name: 'description', stateMutability: 'view', inputs: [], outputs: [{ type: 'string' }] },
  { type: 'function', name: 'decimals', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint8' }] },
  {
    type: 'function',
    name: 'latestRoundData',
    stateMutability: 'view',
    inputs: [],
    outputs: [
      { type: 'uint80' },
      { type: 'int256' },
      { type: 'uint256' },
      { type: 'uint256' },
      { type: 'uint80' },
    ],
  },
  {
    type: 'function',
    name: 'getRoundData',
    stateMutability: 'view',
    inputs: [{ type: 'uint80' }],
    outputs: [
      { type: 'uint80' },
      { type: 'int256' },
      { type: 'uint256' },
      { type: 'uint256' },
      { type: 'uint80' },
    ],
  },
];
const quoteEngineAbi = [
  {
    type: 'function',
    name: 'hashRoute',
    stateMutability: 'pure',
    inputs: [{ name: 'route', type: 'tuple', components: routeComponents }],
    outputs: [{ type: 'bytes32' }],
  },
  {
    type: 'function',
    name: 'quoteBestExactInput',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'params', type: 'tuple', components: quoteParamsComponents },
      { type: 'uint16' },
    ],
    outputs: [{ name: 'result', type: 'tuple', components: quoteResultComponents }],
  },
  {
    type: 'function',
    name: 'quoteBestExactOutput',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'params', type: 'tuple', components: quoteParamsComponents },
      { type: 'uint16' },
    ],
    outputs: [{ name: 'result', type: 'tuple', components: quoteResultComponents }],
  },
  {
    type: 'function',
    name: 'quoteRouteExactInput',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'params', type: 'tuple', components: quoteParamsComponents },
      { name: 'route', type: 'tuple', components: routeComponents },
      { type: 'uint16' },
    ],
    outputs: [{ name: 'result', type: 'tuple', components: quoteResultComponents }],
  },
  {
    type: 'function',
    name: 'quoteRouteExactOutput',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'params', type: 'tuple', components: quoteParamsComponents },
      { name: 'route', type: 'tuple', components: routeComponents },
      { type: 'uint16' },
    ],
    outputs: [{ name: 'result', type: 'tuple', components: quoteResultComponents }],
  },
];
const swapExecutorAbi = [
  {
    type: 'function',
    name: 'swapExactInputWithRoute',
    stateMutability: 'payable',
    inputs: [
      { name: 'params', type: 'tuple', components: quoteParamsComponents },
      { name: 'route', type: 'tuple', components: routeComponents },
      { type: 'uint256' },
      { type: 'address' },
      { type: 'uint256' },
    ],
    outputs: [{ type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'swapExactOutputWithRoute',
    stateMutability: 'payable',
    inputs: [
      { name: 'params', type: 'tuple', components: quoteParamsComponents },
      { name: 'route', type: 'tuple', components: routeComponents },
      { type: 'uint256' },
      { type: 'uint256' },
      { type: 'address' },
      { type: 'uint256' },
    ],
    outputs: [{ type: 'uint256' }, { type: 'uint256' }],
  },
];

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function sameAddress(left, right) {
  return String(left).toLowerCase() === String(right).toLowerCase();
}

function sameRouteToken(left, right) {
  if (sameAddress(left, right)) return true;
  return (
    (sameAddress(left, ZERO_ADDRESS) && sameAddress(right, ADDRESSES.weth))
    || (sameAddress(left, ADDRESSES.weth) && sameAddress(right, ZERO_ADDRESS))
  );
}

function toQuantity(value) {
  return `0x${BigInt(value).toString(16)}`;
}

function decodeAsciiBytes32(value) {
  if (!/^0x[\da-f]{64}$/i.test(value)) return undefined;
  let decoded = '';
  for (let index = 2; index < value.length; index += 2) {
    const byte = Number.parseInt(value.slice(index, index + 2), 16);
    if (byte === 0) break;
    if (byte < 32 || byte > 126) return undefined;
    decoded += String.fromCharCode(byte);
  }
  return decoded || undefined;
}

async function loadEndpoints() {
  const config = JSON.parse(await readFile(CONFIG_PATH, 'utf8'));
  const chain = config.chains?.[String(CHAIN_ID)];
  assert(chain?.probeIntervalMs === 100, 'Robinhood RPC probe interval must be 100 ms');
  const http = chain.httpNodes.filter((endpoint) => !endpoint.disabled);
  const wss = chain.wssNodes.filter((endpoint) => !endpoint.disabled);
  assert(http.length === 2, 'Robinhood must have exactly two enabled HTTP endpoints');
  assert(wss.length === 1, 'Robinhood must have exactly one enabled WSS endpoint');
  return { http, wss };
}

async function rpc(endpoint, method, params = [], id = 1) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const response = await fetch(endpoint.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: PRODUCTION_ORIGIN },
      body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
    });
    if ((response.status === 429 || response.status >= 500) && attempt < 3) continue;
    assert(response.ok, `${endpoint.id} ${method} returned HTTP ${response.status}`);
    const payload = await response.json();
    if (payload.error) {
      const error = new Error(`${endpoint.id} ${method} failed with code ${String(payload.error.code)}`);
      error.rpcData = payload.error.data;
      throw error;
    }
    return payload.result;
  }
  throw new Error(`${endpoint.id} ${method} exhausted retries`);
}

async function readContract(endpoint, address, abi, functionName, args = [], block = 'latest') {
  const data = encodeFunctionData({ abi, functionName, args });
  const result = await rpc(endpoint, 'eth_call', [{ from: SAMPLE_CALLER, to: address, data }, block]);
  return decodeFunctionResult({ abi, functionName, data: result });
}

async function validateHttp(endpoint) {
  const optionsResponse = await fetch(endpoint.url, {
    method: 'OPTIONS',
    headers: {
      origin: PRODUCTION_ORIGIN,
      'access-control-request-method': 'POST',
      'access-control-request-headers': 'content-type',
    },
  });
  assert(optionsResponse.ok, `${endpoint.id} CORS preflight failed`);
  const batchResponse = await fetch(endpoint.url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: PRODUCTION_ORIGIN },
    body: JSON.stringify([
      { jsonrpc: '2.0', id: 11, method: 'eth_chainId', params: [] },
      { jsonrpc: '2.0', id: 12, method: 'eth_blockNumber', params: [] },
    ]),
  });
  assert(batchResponse.ok, `${endpoint.id} Batch returned HTTP ${batchResponse.status}`);
  const batch = await batchResponse.json();
  assert(Array.isArray(batch) && batch.length === 2, `${endpoint.id} JSON-RPC Batch failed`);
  assert(batch.find((item) => item.id === 11)?.result === CHAIN_ID_HEX, `${endpoint.id} Chain ID drift`);
  const [latestBlock, gasPrice, feeHistory] = await Promise.all([
    rpc(endpoint, 'eth_getBlockByNumber', ['latest', false]),
    rpc(endpoint, 'eth_gasPrice'),
    rpc(endpoint, 'eth_feeHistory', ['0x2', 'latest', [25, 50, 75]]),
  ]);
  assert(latestBlock?.baseFeePerGas != null, `${endpoint.id} latest block lacks EIP-1559 base fee`);
  assert(BigInt(gasPrice) > 0n, `${endpoint.id} returned zero gas price`);
  assert(Array.isArray(feeHistory?.baseFeePerGas), `${endpoint.id} eth_feeHistory failed`);
  return {
    endpointId: endpoint.id,
    corsPreflightStatus: optionsResponse.status,
    batchSupported: true,
    latestBlock: latestBlock.number,
    latestTimestamp: Number(BigInt(latestBlock.timestamp)),
    baseFeePerGasWei: BigInt(latestBlock.baseFeePerGas).toString(),
    gasPriceWei: BigInt(gasPrice).toString(),
  };
}

async function validateWss(endpoint) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(endpoint.url);
    const timer = setTimeout(() => {
      socket.close();
      reject(new Error(`${endpoint.id} WSS validation timed out`));
    }, 8_000);
    socket.addEventListener('open', () => {
      socket.send(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] }));
    });
    socket.addEventListener('message', (event) => {
      try {
        const payload = JSON.parse(String(event.data));
        assert(payload.result === CHAIN_ID_HEX, `${endpoint.id} WSS Chain ID drift`);
        clearTimeout(timer);
        socket.close();
        resolve({ endpointId: endpoint.id, chainId: payload.result });
      } catch (error) {
        clearTimeout(timer);
        socket.close();
        reject(error);
      }
    });
    socket.addEventListener('error', () => {
      clearTimeout(timer);
      reject(new Error(`${endpoint.id} WSS handshake failed`));
    });
  });
}

async function validateRuntimes(endpoint) {
  const runtimes = {};
  for (const [key, address] of Object.entries(ADDRESSES)) {
    const runtime = await rpc(endpoint, 'eth_getCode', [address, 'latest']);
    assert(runtime !== '0x', `${endpoint.id} ${key} has empty runtime`);
    runtimes[key] = {
      address,
      bytes: (runtime.length - 2) / 2,
      hash: keccak256(runtime),
    };
  }
  return runtimes;
}

async function validateTokens(endpoint) {
  const expectations = {
    weth: { name: 'WETH', symbol: 'WETH', decimals: 18 },
    usdg: { name: 'Global Dollar', symbol: 'USDG', decimals: 6 },
  };
  const tokens = {};
  for (const key of ['weth', 'usdg']) {
    const [name, symbol, decimals] = await Promise.all([
      readContract(endpoint, ADDRESSES[key], tokenAbi, 'name'),
      readContract(endpoint, ADDRESSES[key], tokenAbi, 'symbol'),
      readContract(endpoint, ADDRESSES[key], tokenAbi, 'decimals'),
    ]);
    const actual = { name, symbol, decimals: Number(decimals) };
    assert(JSON.stringify(actual) === JSON.stringify(expectations[key]), `${endpoint.id} ${key} metadata drift`);
    tokens[key] = actual;
  }
  const depositData = encodeFunctionData({ abi: wethAbi, functionName: 'deposit' });
  await rpc(endpoint, 'eth_call', [{ from: SAMPLE_CALLER, to: ADDRESSES.weth, data: depositData, value: '0x0' }, 'latest']);
  const withdrawData = encodeFunctionData({ abi: wethAbi, functionName: 'withdraw', args: [0n] });
  await rpc(endpoint, 'eth_call', [{ from: SAMPLE_CALLER, to: ADDRESSES.weth, data: withdrawData }, 'latest']);
  return tokens;
}

async function validateUniswap(endpoint) {
  const [v2Factory, v2Weth, v3RouterFactory, v3RouterWeth, positionFactory, positionWeth] = await Promise.all([
    readContract(endpoint, ADDRESSES.v2Router, v2RouterAbi, 'factory'),
    readContract(endpoint, ADDRESSES.v2Router, v2RouterAbi, 'WETH'),
    readContract(endpoint, ADDRESSES.v3SwapRouter, v3PeripheryAbi, 'factory'),
    readContract(endpoint, ADDRESSES.v3SwapRouter, v3PeripheryAbi, 'WETH9'),
    readContract(endpoint, ADDRESSES.v3PositionManager, v3PeripheryAbi, 'factory'),
    readContract(endpoint, ADDRESSES.v3PositionManager, v3PeripheryAbi, 'WETH9'),
  ]);
  assert(sameAddress(v2Factory, ADDRESSES.v2Factory), `${endpoint.id} V2 Router factory mismatch`);
  assert(sameAddress(v2Weth, ADDRESSES.weth), `${endpoint.id} V2 Router WETH mismatch`);
  assert(sameAddress(v3RouterFactory, ADDRESSES.v3Factory), `${endpoint.id} V3 Router factory mismatch`);
  assert(sameAddress(v3RouterWeth, ADDRESSES.weth), `${endpoint.id} V3 Router WETH mismatch`);
  assert(sameAddress(positionFactory, ADDRESSES.v3Factory), `${endpoint.id} PositionManager factory mismatch`);
  assert(sameAddress(positionWeth, ADDRESSES.weth), `${endpoint.id} PositionManager WETH mismatch`);
  const expectedFeeTiers = new Map([[100, 1], [500, 10], [3000, 60], [10000, 200]]);
  const feeTiers = [];
  for (const [fee, expectedTickSpacing] of expectedFeeTiers) {
    const tickSpacing = await readContract(
      endpoint,
      ADDRESSES.v3Factory,
      v3FactoryAbi,
      'feeAmountTickSpacing',
      [fee],
    );
    assert(Number(tickSpacing) === expectedTickSpacing, `${endpoint.id} V3 fee ${fee} tick spacing mismatch`);
    feeTiers.push({ fee, tickSpacing: Number(tickSpacing) });
  }
  const multicallChainId = await readContract(endpoint, ADDRESSES.multicall3, multicallAbi, 'getChainId');
  assert(multicallChainId === BigInt(CHAIN_ID), `${endpoint.id} Multicall3 Chain ID mismatch`);
  return { feeTiers };
}

function validateOracleRound(endpointId, round, nowSeconds, label) {
  const [roundId, answer, , updatedAt, answeredInRound] = round;
  assert(roundId > 0n, `${endpointId} Oracle ${label} round ID is zero`);
  assert(answer > 0n, `${endpointId} Oracle ${label} answer is not positive`);
  assert(updatedAt > 0n && updatedAt <= nowSeconds, `${endpointId} Oracle ${label} timestamp is invalid`);
  assert(answeredInRound >= roundId, `${endpointId} Oracle ${label} answeredInRound is stale`);
  return { roundId, answer, updatedAt, answeredInRound };
}

async function validateOracle(endpoint, nowSeconds) {
  const [description, decimals, latestRound] = await Promise.all([
    readContract(endpoint, ADDRESSES.ethUsdOracle, oracleAbi, 'description'),
    readContract(endpoint, ADDRESSES.ethUsdOracle, oracleAbi, 'decimals'),
    readContract(endpoint, ADDRESSES.ethUsdOracle, oracleAbi, 'latestRoundData'),
  ]);
  assert(String(description).toUpperCase().includes('ETH') && String(description).toUpperCase().includes('USD'), `${endpoint.id} Oracle description mismatch`);
  assert(Number(decimals) === 8, `${endpoint.id} Oracle decimals mismatch`);
  const latest = validateOracleRound(endpoint.id, latestRound, BigInt(nowSeconds), 'latest');
  assert(BigInt(nowSeconds) - latest.updatedAt <= MAX_ORACLE_STALE_SECONDS, `${endpoint.id} Oracle latest round is stale`);
  assert(latest.roundId > 1n, `${endpoint.id} Oracle lacks a historical round`);
  const previousRound = await readContract(
    endpoint,
    ADDRESSES.ethUsdOracle,
    oracleAbi,
    'getRoundData',
    [latest.roundId - 1n],
  );
  const previous = validateOracleRound(endpoint.id, previousRound, BigInt(nowSeconds), 'previous');
  return {
    description,
    decimals: Number(decimals),
    latestRoundId: latest.roundId.toString(),
    latestAnswer: latest.answer.toString(),
    latestUpdatedAt: latest.updatedAt.toString(),
    previousRoundId: previous.roundId.toString(),
    previousUpdatedAt: previous.updatedAt.toString(),
  };
}

function validateRouteShape(route, tokenIn, tokenOut) {
  assert(route.legs.length > 0 && route.legs.length <= 4, 'Route leg count is invalid');
  assert(route.routeHash !== ZERO_REASON, 'Route hash is zero');
  assert(sameRouteToken(route.legs[0].tokenIn, tokenIn), 'Route input token mismatch');
  assert(sameRouteToken(route.legs.at(-1).tokenOut, tokenOut), 'Route output token mismatch');
  let poolHops = 0;
  route.legs.forEach((leg, index) => {
    assert(Number(leg.poolHops) > 0, 'Route leg poolHops is zero');
    poolHops += Number(leg.poolHops);
    if (index + 1 < route.legs.length) {
      assert(sameRouteToken(leg.tokenOut, route.legs[index + 1].tokenIn), 'Route leg continuity mismatch');
    }
  });
  assert(poolHops === Number(route.poolHopCount), 'Route pool hop sum mismatch');
}

async function validateQuote(endpoint, method, params) {
  const quote = await readContract(
    endpoint,
    ADDRESSES.quoteEngine,
    quoteEngineAbi,
    method,
    [params, DEFAULT_SLIPPAGE_BPS],
  );
  const reason = decodeAsciiBytes32(quote.reason);
  assert(quote.ok, `${endpoint.id} ${method} failed: ${reason ?? quote.reason}`);
  assert(quote.reason === ZERO_REASON, `${endpoint.id} ${method} returned a non-zero success reason`);
  assert(quote.amountIn > 0n && quote.amountOut > 0n, `${endpoint.id} ${method} returned zero amount`);
  validateRouteShape(quote.route, params.tokenIn, params.tokenOut);
  const hash = await readContract(endpoint, ADDRESSES.quoteEngine, quoteEngineAbi, 'hashRoute', [quote.route]);
  assert(hash === quote.route.routeHash, `${endpoint.id} ${method} route hash mismatch`);
  const feeTokens = [ZERO_ADDRESS, ADDRESSES.weth, ADDRESSES.usdg];
  assert(feeTokens.some((address) => sameAddress(address, quote.feeToken)), `${endpoint.id} ${method} returned an unexpected fee token`);
  return quote;
}

async function validateCommonQuotes(endpoint) {
  const pairs = [
    { key: 'eth-usdg', tokenIn: ZERO_ADDRESS, tokenOut: ADDRESSES.usdg, input: TAX_SAMPLE_WEI, output: 1_000_000n },
    { key: 'usdg-eth', tokenIn: ADDRESSES.usdg, tokenOut: ZERO_ADDRESS, input: 1_000_000n, output: TAX_SAMPLE_WEI },
    { key: 'weth-usdg', tokenIn: ADDRESSES.weth, tokenOut: ADDRESSES.usdg, input: TAX_SAMPLE_WEI, output: 1_000_000n },
    { key: 'usdg-weth', tokenIn: ADDRESSES.usdg, tokenOut: ADDRESSES.weth, input: 1_000_000n, output: TAX_SAMPLE_WEI },
  ];
  const results = [];
  for (const pair of pairs) {
    const exactInputParams = {
      tokenIn: pair.tokenIn,
      tokenOut: pair.tokenOut,
      amountIn: pair.input,
      amountOut: 0n,
      feeMode: 0,
    };
    const exactInput = await validateQuote(endpoint, 'quoteBestExactInput', exactInputParams);
    const refreshedInput = await readContract(
      endpoint,
      ADDRESSES.quoteEngine,
      quoteEngineAbi,
      'quoteRouteExactInput',
      [exactInputParams, exactInput.route, DEFAULT_SLIPPAGE_BPS],
    );
    assert(refreshedInput.ok && refreshedInput.amountOut > 0n, `${endpoint.id} ${pair.key} fixed exact-input refresh failed`);
    const exactOutputParams = {
      tokenIn: pair.tokenIn,
      tokenOut: pair.tokenOut,
      amountIn: 0n,
      amountOut: pair.output,
      feeMode: 0,
    };
    const exactOutput = await validateQuote(endpoint, 'quoteBestExactOutput', exactOutputParams);
    const refreshedOutput = await readContract(
      endpoint,
      ADDRESSES.quoteEngine,
      quoteEngineAbi,
      'quoteRouteExactOutput',
      [exactOutputParams, exactOutput.route, DEFAULT_SLIPPAGE_BPS],
    );
    assert(refreshedOutput.ok && refreshedOutput.requiredAmountIn > 0n, `${endpoint.id} ${pair.key} fixed exact-output refresh failed`);
    const deadline = BigInt(Math.floor(Date.now() / 1000) + 1200);
    const exactInputCalldata = encodeFunctionData({
      abi: swapExecutorAbi,
      functionName: 'swapExactInputWithRoute',
      args: [exactInputParams, exactInput.route, exactInput.amountOutMin, SAMPLE_CALLER, deadline],
    });
    const exactOutputCalldata = encodeFunctionData({
      abi: swapExecutorAbi,
      functionName: 'swapExactOutputWithRoute',
      args: [
        exactOutputParams,
        exactOutput.route,
        exactOutput.amountOut,
        exactOutput.maxAmountIn,
        SAMPLE_CALLER,
        deadline,
      ],
    });
    results.push({
      key: pair.key,
      exactInput: {
        amountOut: exactInput.amountOut.toString(),
        routeHash: exactInput.route.routeHash,
        protocolTypes: exactInput.route.legs.map((leg) => Number(leg.protocolType)),
        calldataBytes: (exactInputCalldata.length - 2) / 2,
      },
      exactOutput: {
        requiredAmountIn: exactOutput.requiredAmountIn.toString(),
        routeHash: exactOutput.route.routeHash,
        protocolTypes: exactOutput.route.legs.map((leg) => Number(leg.protocolType)),
        calldataBytes: (exactOutputCalldata.length - 2) / 2,
      },
    });
  }
  return results;
}

async function probeRegressionRoutes(endpoint) {
  const results = [];
  for (const token of REGRESSION_TOKENS) {
    const params = {
      tokenIn: ZERO_ADDRESS,
      tokenOut: token,
      amountIn: TAX_SAMPLE_WEI,
      amountOut: 0n,
      feeMode: 0,
    };
    try {
      const quote = await readContract(
        endpoint,
        ADDRESSES.quoteEngine,
        quoteEngineAbi,
        'quoteBestExactInput',
        [params, DEFAULT_SLIPPAGE_BPS],
      );
      results.push({
        token,
        ok: quote.ok && quote.amountOut > 0n,
        reason: decodeAsciiBytes32(quote.reason) ?? quote.reason,
        amountOut: quote.amountOut.toString(),
        routeHash: quote.route.routeHash,
        protocolTypes: quote.route.legs.map((leg) => Number(leg.protocolType)),
      });
    } catch (error) {
      results.push({ token, ok: false, reason: error.message, protocolTypes: [] });
    }
  }
  assert(results.some((result) => result.ok && result.protocolTypes.includes(0)), `${endpoint.id} has no usable V2 regression route`);
  assert(results.some((result) => result.ok && result.protocolTypes.includes(1)), `${endpoint.id} has no usable V3 regression route`);
  return results;
}

async function probeV4Registration(endpoint) {
  const results = [];
  for (const token of V4_CANDIDATE_TOKENS) {
    const params = {
      tokenIn: ZERO_ADDRESS,
      tokenOut: token,
      amountIn: TAX_SAMPLE_WEI,
      amountOut: 0n,
      feeMode: 0,
    };
    try {
      const quote = await readContract(
        endpoint,
        ADDRESSES.quoteEngine,
        quoteEngineAbi,
        'quoteBestExactInput',
        [params, DEFAULT_SLIPPAGE_BPS],
      );
      const reason = decodeAsciiBytes32(quote.reason) ?? quote.reason;
      if (!quote.ok) {
        results.push({ token, status: reason === 'NO_ROUTE' ? 'no-route' : 'failed', reason });
        continue;
      }
      validateRouteShape(quote.route, ZERO_ADDRESS, token);
      const v4Legs = quote.route.legs.filter((leg) => Number(leg.protocolType) === 4);
      if (v4Legs.length === 0) {
        results.push({
          token,
          status: 'non-v4-route',
          routeHash: quote.route.routeHash,
          protocolTypes: quote.route.legs.map((leg) => Number(leg.protocolType)),
        });
        continue;
      }
      assert(v4Legs.every((leg) => leg.adapterData !== '0x'), `${endpoint.id} V4 adapterData is empty`);
      const hash = await readContract(endpoint, ADDRESSES.quoteEngine, quoteEngineAbi, 'hashRoute', [quote.route]);
      assert(hash === quote.route.routeHash, `${endpoint.id} V4 route hash mismatch`);
      const deadline = BigInt(Math.floor(Date.now() / 1000) + 1200);
      const calldata = encodeFunctionData({
        abi: swapExecutorAbi,
        functionName: 'swapExactInputWithRoute',
        args: [params, quote.route, quote.amountOutMin, SAMPLE_CALLER, deadline],
      });
      const transaction = {
        from: SAMPLE_CALLER,
        to: ADDRESSES.swapExecutor,
        data: calldata,
        value: toQuantity(params.amountIn),
      };
      const override = { [SAMPLE_CALLER]: { balance: toQuantity(10n ** 18n) } };
      await rpc(endpoint, 'eth_call', [transaction, 'latest', override]);
      const gas = await rpc(endpoint, 'eth_estimateGas', [transaction, 'latest', override]);
      assert(BigInt(gas) > 0n, `${endpoint.id} V4 gas estimate is zero`);
      results.push({
        token,
        status: 'passed',
        routeHash: quote.route.routeHash,
        gas: BigInt(gas).toString(),
        protocolTypes: quote.route.legs.map((leg) => Number(leg.protocolType)),
      });
    } catch (error) {
      results.push({ token, status: 'failed', reason: error.message });
    }
  }
  const passed = results.find((result) => result.status === 'passed');
  if (passed) return { status: 'passed', results };
  const pending = results.length > 0 && results.every(
    (result) => result.status === 'no-route' || result.status === 'non-v4-route',
  );
  assert(
    allowPendingV4Registration && pending,
    allowPendingV4Registration
      ? `${endpoint.id} V4 failure is not the permitted stable NO_ROUTE registration state: ${JSON.stringify(results)}`
      : `${endpoint.id} has no executable protocolType=4 route; register the QuoteEngine PoolKey first`,
  );
  return { status: 'pending-v4-poolkey-registration', results };
}

async function sampleBlockTime(endpoint) {
  const latestHex = await rpc(endpoint, 'eth_blockNumber');
  const latest = BigInt(latestHex);
  const blocks = [];
  for (let offset = 0n; offset < 8n; offset += 1n) {
    const block = await rpc(endpoint, 'eth_getBlockByNumber', [toQuantity(latest - offset), false]);
    blocks.push({ number: BigInt(block.number), timestamp: BigInt(block.timestamp) });
  }
  const elapsedSeconds = Number(blocks[0].timestamp - blocks.at(-1).timestamp);
  return {
    firstBlock: blocks.at(-1).number.toString(),
    lastBlock: blocks[0].number.toString(),
    elapsedSeconds,
    averageMilliseconds: elapsedSeconds * 1000 / (blocks.length - 1),
  };
}

const endpoints = await loadEndpoints();
const httpReports = [];
for (const endpoint of endpoints.http) {
  const network = await validateHttp(endpoint);
  const runtimes = await validateRuntimes(endpoint);
  const tokens = await validateTokens(endpoint);
  const uniswap = await validateUniswap(endpoint);
  const oracle = await validateOracle(endpoint, network.latestTimestamp);
  const commonQuotes = await validateCommonQuotes(endpoint);
  const regressionRoutes = await probeRegressionRoutes(endpoint);
  const v4 = await probeV4Registration(endpoint);
  const blockTime = await sampleBlockTime(endpoint);
  httpReports.push({
    endpointId: endpoint.id,
    network,
    runtimes,
    tokens,
    uniswap,
    oracle,
    commonQuotes,
    regressionRoutes,
    v4,
    blockTime,
  });
}

assert(
  JSON.stringify(httpReports[0].runtimes) === JSON.stringify(httpReports[1].runtimes),
  'Robinhood HTTP endpoints returned different contract runtimes',
);
assert(
  JSON.stringify(httpReports[0].tokens) === JSON.stringify(httpReports[1].tokens),
  'Robinhood HTTP endpoints returned different token metadata',
);
assert(
  httpReports[0].v4.status === httpReports[1].v4.status,
  'Robinhood HTTP endpoints disagree on V4 PoolKey registration state',
);

const wssReports = [];
for (const endpoint of endpoints.wss) {
  wssReports.push(await validateWss(endpoint));
}

const report = {
  schemaVersion: 1,
  generatedAt: new Date().toISOString(),
  chainId: CHAIN_ID,
  readOnly: true,
  allowPendingV4Registration,
  status: httpReports[0].v4.status === 'passed'
    ? 'passed'
    : 'pending-v4-poolkey-registration',
  httpReports,
  wssReports,
};
await mkdir(path.dirname(REPORT_PATH), { recursive: true });
await writeFile(REPORT_PATH, `${JSON.stringify(report, (_, value) => (
  typeof value === 'bigint' ? value.toString() : value
), 2)}\n`, 'utf8');

console.log(
  report.status === 'passed'
    ? 'Robinhood candidate validation passed on two HTTP endpoints and one WSS endpoint; no transaction was signed or broadcast.'
    : 'Robinhood base candidate validation passed; V4 remains pending only because QuoteEngine PoolKeys are not registered. No transaction was signed or broadcast.',
);
