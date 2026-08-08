import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import {
  decodeFunctionResult,
  encodeFunctionData,
  getAddress,
  keccak256,
} from 'viem';

const PRODUCTION_ORIGIN = 'https://app.muskswap.club';
const SAMPLE_CALLER = '0x1111111111111111111111111111111111111111';
const EVIDENCE_PATH = path.join(
  process.cwd(),
  'scripts',
  'fixtures',
  'xlayer-mainnet-evidence.json',
);
const EIP1967_IMPLEMENTATION_SLOT =
  '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc';
const EIP1967_ADMIN_SLOT =
  '0xb53127684a568b3173ae13b9f8a6016e243e63b6e8ee1178d6a717850b5d6103';
const EIP1967_BEACON_SLOT =
  '0xa3f0ad74e5423aebfd80d3ef4346578335a9a72aeaee59ff6cb3582b35133d50';
const EIP1967_SLOTS = [
  EIP1967_IMPLEMENTATION_SLOT,
  EIP1967_ADMIN_SLOT,
  EIP1967_BEACON_SLOT,
];
const ZERO_STORAGE = `0x${'0'.repeat(64)}`;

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
  {
    type: 'function',
    name: 'name',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ type: 'string' }],
  },
  {
    type: 'function',
    name: 'symbol',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ type: 'string' }],
  },
  {
    type: 'function',
    name: 'decimals',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ type: 'uint8' }],
  },
  {
    type: 'function',
    name: 'approve',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'spender', type: 'address' },
      { name: 'amount', type: 'uint256' },
    ],
    outputs: [{ type: 'bool' }],
  },
];

const wrappedNativeAbi = [
  {
    type: 'function',
    name: 'deposit',
    stateMutability: 'payable',
    inputs: [],
    outputs: [],
  },
  {
    type: 'function',
    name: 'withdraw',
    stateMutability: 'nonpayable',
    inputs: [{ name: 'amount', type: 'uint256' }],
    outputs: [],
  },
];

const v2RouterAbi = [
  {
    type: 'function',
    name: 'factory',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ type: 'address' }],
  },
  {
    type: 'function',
    name: 'WETH',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ type: 'address' }],
  },
  {
    type: 'function',
    name: 'WOKB',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ type: 'address' }],
  },
  {
    type: 'function',
    name: 'getAmountOut',
    stateMutability: 'pure',
    inputs: [
      { name: 'amountIn', type: 'uint256' },
      { name: 'reserveIn', type: 'uint256' },
      { name: 'reserveOut', type: 'uint256' },
    ],
    outputs: [{ type: 'uint256' }],
  },
];

const v2FactoryAbi = [
  {
    type: 'function',
    name: 'getPair',
    stateMutability: 'view',
    inputs: [
      { name: 'tokenA', type: 'address' },
      { name: 'tokenB', type: 'address' },
    ],
    outputs: [{ type: 'address' }],
  },
];

const pairAbi = [
  {
    type: 'function',
    name: 'token0',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ type: 'address' }],
  },
  {
    type: 'function',
    name: 'token1',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ type: 'address' }],
  },
  {
    type: 'function',
    name: 'getReserves',
    stateMutability: 'view',
    inputs: [],
    outputs: [
      { type: 'uint112' },
      { type: 'uint112' },
      { type: 'uint32' },
    ],
  },
];

const v3FactoryAbi = [
  {
    type: 'function',
    name: 'feeAmountTickSpacing',
    stateMutability: 'view',
    inputs: [{ name: 'fee', type: 'uint24' }],
    outputs: [{ type: 'int24' }],
  },
  {
    type: 'function',
    name: 'getPool',
    stateMutability: 'view',
    inputs: [
      { name: 'tokenA', type: 'address' },
      { name: 'tokenB', type: 'address' },
      { name: 'fee', type: 'uint24' },
    ],
    outputs: [{ type: 'address' }],
  },
];

const v3PeripheryAbi = [
  {
    type: 'function',
    name: 'factory',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ type: 'address' }],
  },
  {
    type: 'function',
    name: 'WETH9',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ type: 'address' }],
  },
  {
    type: 'function',
    name: 'name',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ type: 'string' }],
  },
  {
    type: 'function',
    name: 'symbol',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ type: 'string' }],
  },
];

const v3PoolAbi = [
  {
    type: 'function',
    name: 'factory',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ type: 'address' }],
  },
  {
    type: 'function',
    name: 'token0',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ type: 'address' }],
  },
  {
    type: 'function',
    name: 'token1',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ type: 'address' }],
  },
  {
    type: 'function',
    name: 'fee',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ type: 'uint24' }],
  },
  {
    type: 'function',
    name: 'tickSpacing',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ type: 'int24' }],
  },
  {
    type: 'function',
    name: 'liquidity',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ type: 'uint128' }],
  },
  {
    type: 'function',
    name: 'slot0',
    stateMutability: 'view',
    inputs: [],
    outputs: [
      { name: 'sqrtPriceX96', type: 'uint160' },
      { name: 'tick', type: 'int24' },
      { name: 'observationIndex', type: 'uint16' },
      { name: 'observationCardinality', type: 'uint16' },
      { name: 'observationCardinalityNext', type: 'uint16' },
      { name: 'feeProtocol', type: 'uint8' },
      { name: 'unlocked', type: 'bool' },
    ],
  },
];

const multicallAbi = [
  {
    type: 'function',
    name: 'getChainId',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ type: 'uint256' }],
  },
];

const aggregatorAbi = [
  {
    type: 'function',
    name: 'description',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ type: 'string' }],
  },
  {
    type: 'function',
    name: 'decimals',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ type: 'uint8' }],
  },
  {
    type: 'function',
    name: 'latestRoundData',
    stateMutability: 'view',
    inputs: [],
    outputs: [
      { name: 'roundId', type: 'uint80' },
      { name: 'answer', type: 'int256' },
      { name: 'startedAt', type: 'uint256' },
      { name: 'updatedAt', type: 'uint256' },
      { name: 'answeredInRound', type: 'uint80' },
    ],
  },
];

const quoteEngineAbi = [
  {
    type: 'function',
    name: 'hashRoute',
    stateMutability: 'pure',
    inputs: [{ name: 'route', type: 'tuple', components: routeComponents }],
    outputs: [{ name: 'hash', type: 'bytes32' }],
  },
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
  {
    type: 'function',
    name: 'quoteBestExactOutput',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'params', type: 'tuple', components: quoteParamsComponents },
      { name: 'slippageBps', type: 'uint16' },
    ],
    outputs: [{ name: 'result', type: 'tuple', components: quoteResultComponents }],
  },
];

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function loadEvidence() {
  const evidence = JSON.parse(await readFile(EVIDENCE_PATH, 'utf8'));
  assert(evidence.schemaVersion === 1, 'Unsupported X Layer evidence schema');
  assert(evidence.chainId === 196, 'X Layer evidence Chain ID drift');
  return evidence;
}

function resolveEndpoints(evidence) {
  const ankrUrl = process.env.XLAYER_ANKR_RPC_URL?.trim();
  assert(
    ankrUrl,
    'XLAYER_ANKR_RPC_URL is required so the candidate gate covers Ankr and an official RPC',
  );
  return [
    { id: 'ankr', url: ankrUrl },
    { id: 'official', url: evidence.officialRpcUrl },
  ];
}

async function rpc(endpoint, method, params = [], id = 1) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const response = await fetch(endpoint.url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: PRODUCTION_ORIGIN,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
    });
    if (
      (response.status === 429 || response.status >= 500)
        && attempt < 4
    ) {
      await new Promise((resolve) => {
        setTimeout(resolve, 250 * (2 ** attempt));
      });
      continue;
    }
    assert(response.ok, `${endpoint.id} ${method} returned HTTP ${response.status}`);
    const payload = await response.json();
    if (payload.error) {
      throw new Error(
        `${endpoint.id} ${method} failed with code ${String(payload.error.code ?? 'unknown')}`,
      );
    }
    return payload.result;
  }
  throw new Error(`${endpoint.id} ${method} exhausted retries`);
}

async function readContract(
  endpoint,
  address,
  abi,
  functionName,
  args = [],
  block = 'latest',
) {
  const data = encodeFunctionData({ abi, functionName, args });
  const result = await rpc(endpoint, 'eth_call', [{ to: address, data }, block]);
  return decodeFunctionResult({ abi, functionName, data: result });
}

async function validateCorsAndBatch(endpoint, evidence) {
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
    headers: {
      'content-type': 'application/json',
      origin: PRODUCTION_ORIGIN,
    },
    body: JSON.stringify([
      { jsonrpc: '2.0', id: 11, method: 'eth_chainId', params: [] },
      { jsonrpc: '2.0', id: 12, method: 'eth_blockNumber', params: [] },
    ]),
  });
  assert(batchResponse.ok, `${endpoint.id} Batch returned HTTP ${batchResponse.status}`);
  const batch = await batchResponse.json();
  assert(Array.isArray(batch) && batch.length === 2, `${endpoint.id} JSON-RPC Batch failed`);
  const chainId = batch.find((entry) => entry.id === 11)?.result;
  assert(chainId === evidence.chainIdHex, `${endpoint.id} returned unexpected Chain ID`);
  return optionsResponse.status;
}

async function validateRuntimeEvidence(endpoint, evidence) {
  const block = await rpc(
    endpoint,
    'eth_getBlockByNumber',
    [evidence.fixedBlock.hex, false],
  );
  assert(block?.hash === evidence.fixedBlock.hash, `${endpoint.id} fixed block hash drift`);
  const runtimes = {};
  for (const [key, contract] of Object.entries(evidence.contracts)) {
    const address = getAddress(contract.address);
    assert(address === contract.address, `${key} is not EIP-55 checksummed`);
    const runtime = await rpc(
      endpoint,
      'eth_getCode',
      [address, evidence.fixedBlock.hex],
    );
    assert(runtime !== '0x', `${endpoint.id} ${key} has empty runtime`);
    const runtimeBytes = (runtime.length - 2) / 2;
    const runtimeHash = keccak256(runtime);
    assert(runtimeBytes === contract.runtimeBytes, `${endpoint.id} ${key} runtime size drift`);
    assert(runtimeHash === contract.runtimeHash, `${endpoint.id} ${key} runtime hash drift`);
    const proxySlots = Object.fromEntries(await Promise.all(
      EIP1967_SLOTS.map(async (slot) => [
        slot,
        await rpc(
          endpoint,
          'eth_getStorageAt',
          [address, slot, evidence.fixedBlock.hex],
        ),
      ]),
    ));
    if (contract.proxy) {
      assert(contract.proxy.kind === 'eip1967', `${key} has an unsupported proxy kind`);
      const implementationAddress = getAddress(
        `0x${proxySlots[EIP1967_IMPLEMENTATION_SLOT].slice(-40)}`,
      );
      const adminAddress = getAddress(`0x${proxySlots[EIP1967_ADMIN_SLOT].slice(-40)}`);
      assert(
        implementationAddress === contract.proxy.implementationAddress,
        `${endpoint.id} ${key} implementation drift`,
      );
      assert(adminAddress === contract.proxy.adminAddress, `${endpoint.id} ${key} admin drift`);
      assert(
        proxySlots[EIP1967_BEACON_SLOT] === '0x0'
          || proxySlots[EIP1967_BEACON_SLOT] === ZERO_STORAGE,
        `${endpoint.id} ${key} beacon slot drift`,
      );
      const implementationRuntime = await rpc(
        endpoint,
        'eth_getCode',
        [implementationAddress, evidence.fixedBlock.hex],
      );
      assert(implementationRuntime !== '0x', `${endpoint.id} ${key} implementation is empty`);
      const implementationRuntimeBytes = (implementationRuntime.length - 2) / 2;
      const implementationRuntimeHash = keccak256(implementationRuntime);
      assert(
        implementationRuntimeBytes === contract.proxy.implementationRuntimeBytes,
        `${endpoint.id} ${key} implementation size drift`,
      );
      assert(
        implementationRuntimeHash === contract.proxy.implementationRuntimeHash,
        `${endpoint.id} ${key} implementation hash drift`,
      );
      runtimes[key] = {
        bytes: runtimeBytes,
        hash: runtimeHash,
        proxy: {
          implementationAddress,
          implementationRuntimeBytes,
          implementationRuntimeHash,
          adminAddress,
        },
      };
      continue;
    }
    for (const value of Object.values(proxySlots)) {
      assert(
        value === '0x0' || value === ZERO_STORAGE,
        `${endpoint.id} ${key} has a non-zero EIP-1967 slot`,
      );
    }
    runtimes[key] = { bytes: runtimeBytes, hash: runtimeHash };
  }
  return runtimes;
}

async function validateTokensAndWrappedNative(endpoint, evidence) {
  const block = evidence.fixedBlock.hex;
  for (const key of Object.keys(evidence.tokens)) {
    const address = evidence.contracts[key].address;
    const expected = evidence.tokens[key];
    const [name, symbol, decimals] = await Promise.all([
      readContract(endpoint, address, tokenAbi, 'name', [], block),
      readContract(endpoint, address, tokenAbi, 'symbol', [], block),
      readContract(endpoint, address, tokenAbi, 'decimals', [], block),
    ]);
    assert(name === expected.name, `${endpoint.id} ${key} name drift`);
    assert(symbol === expected.symbol, `${endpoint.id} ${key} symbol drift`);
    assert(Number(decimals) === expected.decimals, `${endpoint.id} ${key} decimals drift`);
    const approveData = encodeFunctionData({
      abi: tokenAbi,
      functionName: 'approve',
      args: [evidence.contracts.swapExecutor.address, 0n],
    });
    const approveResult = await rpc(endpoint, 'eth_call', [{
      from: SAMPLE_CALLER,
      to: address,
      data: approveData,
    }, block]);
    const approved = decodeFunctionResult({
      abi: tokenAbi,
      functionName: 'approve',
      data: approveResult,
    });
    assert(approved === true, `${endpoint.id} ${key} approve(0) simulation failed`);
  }

  const depositData = encodeFunctionData({
    abi: wrappedNativeAbi,
    functionName: 'deposit',
  });
  await rpc(endpoint, 'eth_call', [{
    from: SAMPLE_CALLER,
    to: evidence.contracts.wokb.address,
    data: depositData,
    value: '0x0',
  }, block]);
  const withdrawData = encodeFunctionData({
    abi: wrappedNativeAbi,
    functionName: 'withdraw',
    args: [0n],
  });
  await rpc(endpoint, 'eth_call', [{
    from: SAMPLE_CALLER,
    to: evidence.contracts.wokb.address,
    data: withdrawData,
  }, block]);
}

async function validateV2Dexes(endpoint, evidence) {
  const block = evidence.fixedBlock.hex;
  const wokb = evidence.contracts.wokb.address;
  const results = [];
  for (const dex of evidence.v2Dexes) {
    const router = evidence.contracts[dex.routerContract].address;
    const factory = evidence.contracts[dex.factoryContract].address;
    const [routerFactory, wrappedNative, amountOut] = await Promise.all([
      readContract(endpoint, router, v2RouterAbi, 'factory', [], block),
      readContract(endpoint, router, v2RouterAbi, dex.wrappedNativeGetter, [], block),
      readContract(
        endpoint,
        router,
        v2RouterAbi,
        'getAmountOut',
        [100_000_000_000_000_000n, 1_000_000_000_000_000_000n, 2_000_000_000_000_000_000n],
        block,
      ),
    ]);
    assert(routerFactory === factory, `${endpoint.id} ${dex.key} factory drift`);
    assert(wrappedNative === wokb, `${endpoint.id} ${dex.key} wrapped native drift`);
    assert(amountOut.toString() === dex.amountOutSample, `${endpoint.id} ${dex.key} fee math drift`);

    const pair = await readContract(
      endpoint,
      factory,
      v2FactoryAbi,
      'getPair',
      [dex.pairToken0, dex.pairToken1],
      block,
    );
    assert(pair === dex.pair, `${endpoint.id} ${dex.key} getPair drift`);
    const pairRuntime = await rpc(endpoint, 'eth_getCode', [pair, block]);
    assert(pairRuntime !== '0x', `${endpoint.id} ${dex.key} pair has empty runtime`);
    const [token0, token1, reserves] = await Promise.all([
      readContract(endpoint, pair, pairAbi, 'token0', [], block),
      readContract(endpoint, pair, pairAbi, 'token1', [], block),
      readContract(endpoint, pair, pairAbi, 'getReserves', [], block),
    ]);
    assert(token0 === dex.pairToken0, `${endpoint.id} ${dex.key} pair token0 drift`);
    assert(token1 === dex.pairToken1, `${endpoint.id} ${dex.key} pair token1 drift`);
    results.push({
      key: dex.key,
      pair,
      swapFeeBps: dex.swapFeeBps,
      reserves: [reserves[0].toString(), reserves[1].toString()],
    });
  }
  return results;
}

async function validateUniswapV3(endpoint, evidence) {
  const block = evidence.fixedBlock.hex;
  const config = evidence.uniswapV3;
  const factory = evidence.contracts[config.factoryContract].address;
  const router = evidence.contracts[config.routerContract].address;
  const quoter = evidence.contracts[config.quoterContract].address;
  const positionManager = evidence.contracts[config.positionManagerContract].address;
  const wrappedNative = evidence.contracts[config.wrappedNativeContract].address;

  const [routerFactory, routerWrappedNative, quoterFactory, quoterWrappedNative] =
    await Promise.all([
      readContract(endpoint, router, v3PeripheryAbi, 'factory', [], block),
      readContract(endpoint, router, v3PeripheryAbi, 'WETH9', [], block),
      readContract(endpoint, quoter, v3PeripheryAbi, 'factory', [], block),
      readContract(endpoint, quoter, v3PeripheryAbi, 'WETH9', [], block),
    ]);
  assert(routerFactory === factory, `${endpoint.id} Uniswap V3 Router factory drift`);
  assert(routerWrappedNative === wrappedNative, `${endpoint.id} Uniswap V3 Router WETH9 drift`);
  assert(quoterFactory === factory, `${endpoint.id} Uniswap V3 Quoter factory drift`);
  assert(quoterWrappedNative === wrappedNative, `${endpoint.id} Uniswap V3 Quoter WETH9 drift`);

  const [managerFactory, managerWrappedNative, managerName, managerSymbol] =
    await Promise.all([
      readContract(endpoint, positionManager, v3PeripheryAbi, 'factory', [], block),
      readContract(endpoint, positionManager, v3PeripheryAbi, 'WETH9', [], block),
      readContract(endpoint, positionManager, v3PeripheryAbi, 'name', [], block),
      readContract(endpoint, positionManager, v3PeripheryAbi, 'symbol', [], block),
    ]);
  assert(managerFactory === factory, `${endpoint.id} Uniswap V3 PositionManager factory drift`);
  assert(
    managerWrappedNative === wrappedNative,
    `${endpoint.id} Uniswap V3 PositionManager WETH9 drift`,
  );
  assert(managerName === config.positionManagerName, `${endpoint.id} PositionManager name drift`);
  assert(managerSymbol === config.positionManagerSymbol, `${endpoint.id} PositionManager symbol drift`);

  const feeTiers = [];
  for (const tier of config.feeTiers) {
    const tickSpacing = await readContract(
      endpoint,
      factory,
      v3FactoryAbi,
      'feeAmountTickSpacing',
      [tier.fee],
      block,
    );
    assert(
      Number(tickSpacing) === tier.tickSpacing,
      `${endpoint.id} Uniswap V3 ${tier.label} tick spacing drift`,
    );
    feeTiers.push({ fee: tier.fee, tickSpacing: Number(tickSpacing) });
  }

  const sample = config.poolSample;
  const token0 = evidence.contracts[sample.token0Contract].address;
  const token1 = evidence.contracts[sample.token1Contract].address;
  const expectedPool = evidence.contracts[sample.poolContract].address;
  const pool = await readContract(
    endpoint,
    factory,
    v3FactoryAbi,
    'getPool',
    [token0, token1, sample.fee],
    block,
  );
  assert(pool === expectedPool, `${endpoint.id} Uniswap V3 sample pool drift`);
  const [poolFactory, poolToken0, poolToken1, poolFee, poolTickSpacing, liquidity, slot0] =
    await Promise.all([
      readContract(endpoint, pool, v3PoolAbi, 'factory', [], block),
      readContract(endpoint, pool, v3PoolAbi, 'token0', [], block),
      readContract(endpoint, pool, v3PoolAbi, 'token1', [], block),
      readContract(endpoint, pool, v3PoolAbi, 'fee', [], block),
      readContract(endpoint, pool, v3PoolAbi, 'tickSpacing', [], block),
      readContract(endpoint, pool, v3PoolAbi, 'liquidity', [], block),
      readContract(endpoint, pool, v3PoolAbi, 'slot0', [], block),
    ]);
  assert(poolFactory === factory, `${endpoint.id} Uniswap V3 pool factory drift`);
  assert(poolToken0 === token0 && poolToken1 === token1, `${endpoint.id} Uniswap V3 pool tokens drift`);
  assert(Number(poolFee) === sample.fee, `${endpoint.id} Uniswap V3 pool fee drift`);
  assert(
    Number(poolTickSpacing) === sample.tickSpacing,
    `${endpoint.id} Uniswap V3 pool tick spacing drift`,
  );
  assert(liquidity > 0n && slot0[0] > 0n && slot0[6] === true, `${endpoint.id} Uniswap V3 pool is inactive`);

  return {
    factory,
    router,
    quoter,
    positionManager,
    wrappedNative,
    feeTiers,
    pool: {
      address: pool,
      token0: poolToken0,
      token1: poolToken1,
      fee: Number(poolFee),
      tickSpacing: Number(poolTickSpacing),
      liquidity: liquidity.toString(),
      sqrtPriceX96: slot0[0].toString(),
      tick: Number(slot0[1]),
    },
  };
}

async function validateRouteFi(endpoint, evidence) {
  const block = evidence.fixedBlock.hex;
  const quoteEngine = evidence.contracts.quoteEngine.address;
  const quoteArgs = [
    {
      tokenIn: evidence.contracts.wokb.address,
      tokenOut: evidence.contracts.usdc.address,
      amountIn: 100_000_000_000_000_000n,
      amountOut: 0n,
      feeMode: 0,
    },
    evidence.routeFi.defaultSlippageBps,
  ];
  const exactInput = await readContract(
    endpoint,
    quoteEngine,
    quoteEngineAbi,
    'quoteBestExactInput',
    quoteArgs,
    block,
  );
  assert(exactInput.ok === true && exactInput.amountOut > 0n, `${endpoint.id} exact-input quote failed`);
  const exactInputHash = await readContract(
    endpoint,
    quoteEngine,
    quoteEngineAbi,
    'hashRoute',
    [exactInput.route],
    block,
  );
  assert(exactInputHash === exactInput.route.routeHash, `${endpoint.id} exact-input route hash drift`);

  const exactOutput = await readContract(
    endpoint,
    quoteEngine,
    quoteEngineAbi,
    'quoteBestExactOutput',
    [
      {
        tokenIn: evidence.contracts.wokb.address,
        tokenOut: evidence.contracts.usdc.address,
        amountIn: 0n,
        amountOut: 1_000_000n,
        feeMode: 0,
      },
      evidence.routeFi.defaultSlippageBps,
    ],
    block,
  );
  assert(
    exactOutput.ok === true && exactOutput.requiredAmountIn > 0n,
    `${endpoint.id} exact-output quote failed`,
  );
  const exactOutputHash = await readContract(
    endpoint,
    quoteEngine,
    quoteEngineAbi,
    'hashRoute',
    [exactOutput.route],
    block,
  );
  assert(exactOutputHash === exactOutput.route.routeHash, `${endpoint.id} exact-output route hash drift`);

  const observedVenueKeys = [
    ...exactInput.route.legs,
    ...exactOutput.route.legs,
  ].map((leg) => String(leg.venueKey).toLowerCase());
  const algebraQuote = await readContract(
    endpoint,
    quoteEngine,
    quoteEngineAbi,
    'quoteBestExactInput',
    [
      {
        tokenIn: evidence.contracts.usdc.address,
        tokenOut: evidence.contracts.weth.address,
        amountIn: 1_000_000n,
        amountOut: 0n,
        feeMode: 0,
      },
      evidence.routeFi.defaultSlippageBps,
    ],
    block,
  );
  assert(algebraQuote.ok === true && algebraQuote.amountOut > 0n, `${endpoint.id} Algebra quote failed`);
  const algebraHash = await readContract(
    endpoint,
    quoteEngine,
    quoteEngineAbi,
    'hashRoute',
    [algebraQuote.route],
    block,
  );
  assert(algebraHash === algebraQuote.route.routeHash, `${endpoint.id} Algebra route hash drift`);
  const algebraLeg = algebraQuote.route.legs.find(
    (leg) =>
      Number(leg.protocolType) === evidence.routeFi.algebraDirectSample.protocolType
      && String(leg.venueKey).toLowerCase() === evidence.routeFi.quickswapVenueKey,
  );
  assert(algebraLeg, `${endpoint.id} Algebra venue identity drift`);
  for (const field of ['adapter', 'tokenIn', 'tokenOut', 'pool', 'adapterData']) {
    assert(
      String(algebraLeg[field]).toLowerCase()
        === evidence.routeFi.algebraDirectSample[field].toLowerCase(),
      `${endpoint.id} Algebra ${field} drift`,
    );
  }
  assert(
    Number(algebraLeg.fee) === evidence.routeFi.algebraDirectSample.fee
      && Number(algebraLeg.poolHops) === evidence.routeFi.algebraDirectSample.poolHops,
    `${endpoint.id} Algebra fee or hop shape drift`,
  );
  observedVenueKeys.push(
    ...algebraQuote.route.legs.map((leg) => String(leg.venueKey).toLowerCase()),
  );
  const uniswapV3Sample = evidence.routeFi.uniswapV3DirectSample;
  const [uniswapV3ExactInput, uniswapV3ExactOutput] = await Promise.all([
    readContract(
      endpoint,
      quoteEngine,
      quoteEngineAbi,
      'quoteBestExactInput',
      [
        {
          tokenIn: uniswapV3Sample.tokenIn,
          tokenOut: uniswapV3Sample.tokenOut,
          amountIn: 1_000_000n,
          amountOut: 0n,
          feeMode: 0,
        },
        evidence.routeFi.defaultSlippageBps,
      ],
      block,
    ),
    readContract(
      endpoint,
      quoteEngine,
      quoteEngineAbi,
      'quoteBestExactOutput',
      [
        {
          tokenIn: uniswapV3Sample.tokenIn,
          tokenOut: uniswapV3Sample.tokenOut,
          amountIn: 0n,
          amountOut: 10_000_000_000_000_000n,
          feeMode: 0,
        },
        evidence.routeFi.defaultSlippageBps,
      ],
      block,
    ),
  ]);
  assert(
    uniswapV3ExactInput.ok === true && uniswapV3ExactInput.amountOut > 0n,
    `${endpoint.id} Uniswap V3 exact-input quote failed`,
  );
  assert(
    uniswapV3ExactOutput.ok === true && uniswapV3ExactOutput.requiredAmountIn > 0n,
    `${endpoint.id} Uniswap V3 exact-output quote failed`,
  );
  for (const [quoteName, quote] of [
    ['exact-input', uniswapV3ExactInput],
    ['exact-output', uniswapV3ExactOutput],
  ]) {
    const routeHash = await readContract(
      endpoint,
      quoteEngine,
      quoteEngineAbi,
      'hashRoute',
      [quote.route],
      block,
    );
    assert(routeHash === quote.route.routeHash, `${endpoint.id} Uniswap V3 ${quoteName} hash drift`);
    const routeLeg = quote.route.legs.find(
      (leg) =>
        Number(leg.protocolType) === uniswapV3Sample.protocolType
        && String(leg.venueKey).toLowerCase() === evidence.routeFi.uniswapV3VenueKey,
    );
    assert(routeLeg, `${endpoint.id} Uniswap V3 ${quoteName} venue identity drift`);
    for (const field of ['adapter', 'tokenIn', 'tokenOut', 'pool', 'adapterData']) {
      assert(
        String(routeLeg[field]).toLowerCase() === uniswapV3Sample[field].toLowerCase(),
        `${endpoint.id} Uniswap V3 ${quoteName} ${field} drift`,
      );
    }
    assert(
      Number(routeLeg.fee) === uniswapV3Sample.fee
        && Number(routeLeg.poolHops) === uniswapV3Sample.poolHops,
      `${endpoint.id} Uniswap V3 ${quoteName} fee or hop shape drift`,
    );
    observedVenueKeys.push(...quote.route.legs.map((leg) => String(leg.venueKey).toLowerCase()));
  }
  const knownVenueKeys = new Set([
    evidence.routeFi.potatoVenueKey,
    evidence.routeFi.quickswapVenueKey,
    evidence.routeFi.uniswapV3VenueKey,
  ]);
  assert(
    observedVenueKeys.every((venueKey) => knownVenueKeys.has(venueKey)),
    `${endpoint.id} returned an unreviewed RouteFi venue`,
  );

  return {
    exactInputAmountOut: exactInput.amountOut.toString(),
    exactOutputRequiredAmountIn: exactOutput.requiredAmountIn.toString(),
    observedVenueKeys: [...new Set(observedVenueKeys)],
    algebraRoute: algebraQuote.route.legs.map((leg) => ({
      protocolType: Number(leg.protocolType),
      venueKey: leg.venueKey,
      adapter: leg.adapter,
      tokenIn: leg.tokenIn,
      tokenOut: leg.tokenOut,
      pool: leg.pool,
      fee: Number(leg.fee),
      adapterData: leg.adapterData,
      poolHops: Number(leg.poolHops),
    })),
    uniswapV3ExactInputAmountOut: uniswapV3ExactInput.amountOut.toString(),
    uniswapV3ExactOutputRequiredAmountIn:
      uniswapV3ExactOutput.requiredAmountIn.toString(),
  };
}

async function validateChainServices(endpoint, evidence) {
  const block = evidence.fixedBlock.hex;
  const chainId = await readContract(
    endpoint,
    evidence.contracts.multicall3.address,
    multicallAbi,
    'getChainId',
    [],
    block,
  );
  assert(chainId === BigInt(evidence.chainId), `${endpoint.id} Multicall3 Chain ID drift`);

  const [oracleDescription, oracleDecimals, oracleRound] = await Promise.all([
    readContract(endpoint, evidence.contracts.oracle.address, aggregatorAbi, 'description'),
    readContract(endpoint, evidence.contracts.oracle.address, aggregatorAbi, 'decimals'),
    readContract(endpoint, evidence.contracts.oracle.address, aggregatorAbi, 'latestRoundData'),
  ]);
  assert(oracleDescription === evidence.oracle.description, `${endpoint.id} Oracle description drift`);
  assert(Number(oracleDecimals) === evidence.oracle.decimals, `${endpoint.id} Oracle decimals drift`);
  assert(oracleRound[1] > 0n && oracleRound[3] > 0n, `${endpoint.id} Oracle latest round invalid`);

  const [sequencerDescription, sequencerDecimals, sequencerRound] = await Promise.all([
    readContract(endpoint, evidence.contracts.sequencer.address, aggregatorAbi, 'description'),
    readContract(endpoint, evidence.contracts.sequencer.address, aggregatorAbi, 'decimals'),
    readContract(endpoint, evidence.contracts.sequencer.address, aggregatorAbi, 'latestRoundData'),
  ]);
  assert(
    sequencerDescription === evidence.sequencer.description,
    `${endpoint.id} Sequencer description drift`,
  );
  assert(
    Number(sequencerDecimals) === evidence.sequencer.decimals,
    `${endpoint.id} Sequencer decimals drift`,
  );
  assert(sequencerRound[1] === 0n, `${endpoint.id} Sequencer reports unavailable`);

  const latestBlock = await rpc(endpoint, 'eth_getBlockByNumber', ['latest', false]);
  assert(latestBlock?.baseFeePerGas != null, `${endpoint.id} latest block lacks base fee`);
  const gasPrice = BigInt(await rpc(endpoint, 'eth_gasPrice'));
  assert(gasPrice >= BigInt(latestBlock.baseFeePerGas), `${endpoint.id} gas price is below base fee`);
  return {
    latestBlock: latestBlock.number,
    baseFeePerGasWei: BigInt(latestBlock.baseFeePerGas).toString(),
    gasPriceWei: gasPrice.toString(),
    oracleUpdatedAt: oracleRound[3].toString(),
    sequencerStartedAt: sequencerRound[2].toString(),
  };
}

async function validateEndpoint(endpoint, evidence) {
  const corsPreflightStatus = await validateCorsAndBatch(endpoint, evidence);
  // Public X Layer RPC applies burst limits. Keep evidence groups sequential
  // and let each group's small independent reads retain their local batching.
  const runtimes = await validateRuntimeEvidence(endpoint, evidence);
  const v2Dexes = await validateV2Dexes(endpoint, evidence);
  const uniswapV3 = await validateUniswapV3(endpoint, evidence);
  const routeFi = await validateRouteFi(endpoint, evidence);
  const chainServices = await validateChainServices(endpoint, evidence);
  await validateTokensAndWrappedNative(endpoint, evidence);
  return {
    endpointId: endpoint.id,
    corsPreflightStatus,
    runtimes,
    v2Dexes,
    uniswapV3,
    routeFi,
    chainServices,
  };
}

const evidence = await loadEvidence();
const endpointReports = [];
for (const endpoint of resolveEndpoints(evidence)) {
  endpointReports.push(await validateEndpoint(endpoint, evidence));
}
assert(
  JSON.stringify(endpointReports[0].runtimes) === JSON.stringify(endpointReports[1].runtimes),
  'Ankr and official runtime evidence diverged',
);
assert(
  JSON.stringify(endpointReports[0].v2Dexes) === JSON.stringify(endpointReports[1].v2Dexes),
  'Ankr and official V2 evidence diverged',
);
assert(
  JSON.stringify(endpointReports[0].uniswapV3)
    === JSON.stringify(endpointReports[1].uniswapV3),
  'Ankr and official Uniswap V3 evidence diverged',
);

const report = {
  schemaVersion: 1,
  generatedAt: new Date().toISOString(),
  chainId: evidence.chainId,
  fixedBlock: evidence.fixedBlock,
  readOnly: true,
  endpointReports,
};
const reportDirectory = path.join(process.cwd(), '.tmp');
await mkdir(reportDirectory, { recursive: true });
await writeFile(
  path.join(reportDirectory, 'xlayer-candidate-validation-latest.json'),
  `${JSON.stringify(report, null, 2)}\n`,
  'utf8',
);
console.log(
  `X Layer candidate evidence passed on ${endpointReports.length} RPC providers; no transaction was signed or broadcast.`,
);
