import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import {
  decodeFunctionResult,
  encodeFunctionData,
  getAddress,
  keccak256,
} from 'viem';

const CHAIN_ID = 860621;
const CHAIN_ID_HEX = '0xd21cd';
const PRODUCTION_ORIGIN = 'https://app.muskswap.club';
const ENDPOINTS = [
  'https://pgpnode.pgachain.org',
  'https://api.elastos.io/pg',
  'https://newpgp.battlechicken.cn',
];

// User-provided contracts; current production addresses and trust boundaries are
// recorded in the PGP chain profile, deployment record, and docs/trading/common-rules.md.
const ADDRESSES = {
  wpga: getAddress('0x1369a5f999618607bB0bb92892Ef69e2233F88f8'),
  fist: getAddress('0x800E5c441b84a3E809E2ec922BeEE9f32f954B11'),
  btcd: getAddress('0xF9BF836FEd97a9c9Bfe4D4c28316b9400C59Cc6B'),
  quoteEngine: getAddress('0x297322d895026FAEf94f3C0d2581685cBA470a8A'),
  swapExecutor: getAddress('0x4e5F22A5f904DA446113D6F489169fc488F523D4'),
  router: getAddress('0x3F67bDFB5003723e70bf18C7F6239814a2437bA8'),
  factory: getAddress('0x0f7A4EBDA3E4b70493Bc7b10E77299E4A0eF8681'),
  wpgaFistPair: getAddress('0x9e30E95C73df41d26a21609bbfD387A7b84759Cc'),
  multicall3: getAddress('0xEFeeC38B53895D8228e2D63AE6e467C0AD6cd629'),
  btcdImplementation: getAddress('0x0F0c7369887fB5d87f097803EBd9f73c34239E3a'),
  btcdProxyAdmin: getAddress('0x6dc683EC0259f58E0a7f66D3C97aa01Bc5511BF1'),
};

const EXPECTED_RUNTIME_HASHES = {
  wpga: '0x4d9d7b943857ebe84e4314e07d65e515231b67e96bcd8875c2746f4b7a226774',
  fist: '0xfcb1a15ed8a9e0a5b70b84850f4b8aadbed3305a5b49acc1c5e0ba2568739633',
  btcd: '0x4d9be648c5bf39973670d9f8b481d5d0b971e6a2db2deccc6b98cde21c5dd83e',
  quoteEngine: '0xca25e7615a64fcc402f45f12a3dcaef68835a86746fc6c88c26015297ec6a675',
  swapExecutor: '0xad65c88f2f4d3655d38aaa278453c015bba1eb2d8d58bc0af4747a06dce04303',
  router: '0xded549da87e13245cd050d3ee8038dc27f475b30eff700859787aaaa38897f49',
  factory: '0x792d12f6b0dea14e408c4bc3678819d7c1474e41784a2d37cbae0ee9ba1fa258',
  wpgaFistPair: '0x722082bcdf230426595d7ffea31381219fa76648cb61d0e02b8bb9b58bbee6af',
  multicall3: '0x975dc775c07a089bee6496cfff8e7d49cb43c8c946744354320fc78134e74be6',
  btcdImplementation: '0xf50260f0c525b3576932d0b425010404587127f47f9650284cc282ddefc10612',
  btcdProxyAdmin: '0x4e8a5693ecb0da4b8382ea10c4a2de307f3aefc5e894324ea538d420ee085cbc',
};

const readAbi = [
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
    name: 'getPair',
    stateMutability: 'view',
    inputs: [{ type: 'address' }, { type: 'address' }],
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
    name: 'getReserves',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ type: 'uint112' }, { type: 'uint112' }, { type: 'uint32' }],
  },
  {
    type: 'function',
    name: 'getChainId',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'getProxyImplementation',
    stateMutability: 'view',
    inputs: [{ type: 'address' }],
    outputs: [{ type: 'address' }],
  },
  {
    type: 'function',
    name: 'getProxyAdmin',
    stateMutability: 'view',
    inputs: [{ type: 'address' }],
    outputs: [{ type: 'address' }],
  },
];

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function rpc(endpoint, method, params = [], id = 1) {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: PRODUCTION_ORIGIN,
    },
    body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
  });
  assert(response.ok, `${endpoint} ${method} returned HTTP ${response.status}`);
  const payload = await response.json();
  if (payload.error) {
    throw new Error(`${endpoint} ${method} failed: ${JSON.stringify(payload.error)}`);
  }
  return payload.result;
}

async function readContract(endpoint, address, functionName, args = []) {
  const data = encodeFunctionData({ abi: readAbi, functionName, args });
  const result = await rpc(endpoint, 'eth_call', [{ to: address, data }, 'latest']);
  return decodeFunctionResult({ abi: readAbi, functionName, data: result });
}

function reservesByToken(pair, tokenA, tokenB) {
  const token0 = pair.token0.toLowerCase();
  if (token0 === tokenA.toLowerCase()) {
    return { reserveA: pair.reserve0, reserveB: pair.reserve1 };
  }
  assert(token0 === tokenB.toLowerCase(), 'Pair token0 does not match either expected token');
  return { reserveA: pair.reserve1, reserveB: pair.reserve0 };
}

async function readPair(endpoint, tokenA, tokenB) {
  const pairAddress = await readContract(
    endpoint,
    ADDRESSES.factory,
    'getPair',
    [tokenA, tokenB],
  );
  assert(pairAddress !== '0x0000000000000000000000000000000000000000', 'Factory returned zero pair');
  const [factory, token0, token1, reserves] = await Promise.all([
    readContract(endpoint, pairAddress, 'factory'),
    readContract(endpoint, pairAddress, 'token0'),
    readContract(endpoint, pairAddress, 'token1'),
    readContract(endpoint, pairAddress, 'getReserves'),
  ]);
  assert(factory === ADDRESSES.factory, `Pair ${pairAddress} factory mismatch`);
  const expectedTokens = new Set([tokenA.toLowerCase(), tokenB.toLowerCase()]);
  assert(expectedTokens.has(token0.toLowerCase()), `Pair ${pairAddress} token0 mismatch`);
  assert(expectedTokens.has(token1.toLowerCase()), `Pair ${pairAddress} token1 mismatch`);
  return {
    address: pairAddress,
    token0,
    token1,
    reserve0: reserves[0],
    reserve1: reserves[1],
  };
}

async function validateEndpoint(endpoint) {
  const optionsResponse = await fetch(endpoint, {
    method: 'OPTIONS',
    headers: {
      origin: PRODUCTION_ORIGIN,
      'access-control-request-method': 'POST',
      'access-control-request-headers': 'content-type',
    },
  });
  assert(optionsResponse.ok, `${endpoint} CORS preflight failed`);

  const chainId = await rpc(endpoint, 'eth_chainId');
  assert(chainId === CHAIN_ID_HEX, `${endpoint} returned unexpected Chain ID ${chainId}`);

  const batchResponse = await fetch(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: PRODUCTION_ORIGIN },
    body: JSON.stringify([
      { jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] },
      { jsonrpc: '2.0', id: 2, method: 'eth_blockNumber', params: [] },
    ]),
  });
  const batch = await batchResponse.json();
  assert(Array.isArray(batch) && batch.length === 2, `${endpoint} JSON-RPC Batch failed`);

  const runtimes = {};
  for (const [key, address] of Object.entries(ADDRESSES)) {
    const runtime = await rpc(endpoint, 'eth_getCode', [address, 'latest']);
    assert(runtime !== '0x', `${endpoint} ${key} has empty runtime`);
    const runtimeHash = keccak256(runtime);
    assert(
      runtimeHash === EXPECTED_RUNTIME_HASHES[key],
      `${endpoint} ${key} runtime hash drifted to ${runtimeHash}`,
    );
    runtimes[key] = {
      bytes: (runtime.length - 2) / 2,
      hash: runtimeHash,
    };
  }

  const latestBlock = await rpc(endpoint, 'eth_getBlockByNumber', ['latest', false]);
  assert(latestBlock && latestBlock.baseFeePerGas == null, `${endpoint} unexpectedly enabled EIP-1559`);
  const gasPrice = BigInt(await rpc(endpoint, 'eth_gasPrice'));
  assert(gasPrice > 0n, `${endpoint} returned a zero gas price`);

  const [routerFactory, routerWrappedNative, configuredPair, multicallChainId] =
    await Promise.all([
      readContract(endpoint, ADDRESSES.router, 'factory'),
      readContract(endpoint, ADDRESSES.router, 'WETH'),
      readContract(endpoint, ADDRESSES.factory, 'getPair', [ADDRESSES.wpga, ADDRESSES.fist]),
      readContract(endpoint, ADDRESSES.multicall3, 'getChainId'),
    ]);
  assert(routerFactory === ADDRESSES.factory, `${endpoint} Router factory mismatch`);
  assert(routerWrappedNative === ADDRESSES.wpga, `${endpoint} Router WETH mismatch`);
  assert(configuredPair === ADDRESSES.wpgaFistPair, `${endpoint} WPGA/FIST pair mismatch`);
  assert(multicallChainId === BigInt(CHAIN_ID), `${endpoint} Multicall3 Chain ID mismatch`);

  const [proxyImplementation, proxyAdmin] = await Promise.all([
    readContract(
      endpoint,
      ADDRESSES.btcdProxyAdmin,
      'getProxyImplementation',
      [ADDRESSES.btcd],
    ),
    readContract(endpoint, ADDRESSES.btcdProxyAdmin, 'getProxyAdmin', [ADDRESSES.btcd]),
  ]);
  assert(proxyImplementation === ADDRESSES.btcdImplementation, `${endpoint} BTCD implementation drift`);
  assert(proxyAdmin === ADDRESSES.btcdProxyAdmin, `${endpoint} BTCD ProxyAdmin drift`);

  const [btcdWpgaPair, btcdFistPair, wpgaFistPair] = await Promise.all([
    readPair(endpoint, ADDRESSES.btcd, ADDRESSES.wpga),
    readPair(endpoint, ADDRESSES.btcd, ADDRESSES.fist),
    readPair(endpoint, ADDRESSES.wpga, ADDRESSES.fist),
  ]);
  const btcdWpga = reservesByToken(btcdWpgaPair, ADDRESSES.btcd, ADDRESSES.wpga);
  const btcdFist = reservesByToken(btcdFistPair, ADDRESSES.btcd, ADDRESSES.fist);
  const wpgaFist = reservesByToken(wpgaFistPair, ADDRESSES.wpga, ADDRESSES.fist);
  assert(btcdWpga.reserveA >= 100_000n * 10n ** 18n, `${endpoint} BTCD anchor reserve too low`);
  const primaryPgaUsdX18 = btcdWpga.reserveA * 10n ** 18n / btcdWpga.reserveB;
  const btcdPerFistX18 = btcdFist.reserveA * 10n ** 18n / btcdFist.reserveB;
  const wpgaPerFistX18 = wpgaFist.reserveA * 10n ** 18n / wpgaFist.reserveB;
  const crossPgaUsdX18 = btcdPerFistX18 * 10n ** 18n / wpgaPerFistX18;
  const maximum = primaryPgaUsdX18 > crossPgaUsdX18
    ? primaryPgaUsdX18
    : crossPgaUsdX18;
  const deviation = primaryPgaUsdX18 > crossPgaUsdX18
    ? primaryPgaUsdX18 - crossPgaUsdX18
    : crossPgaUsdX18 - primaryPgaUsdX18;
  const deviationBps = deviation * 10_000n / maximum;
  assert(deviationBps <= 500n, `${endpoint} stable-anchor deviation is ${deviationBps} bps`);

  return {
    endpoint,
    chainId,
    batchSupported: true,
    corsPreflightStatus: optionsResponse.status,
    gasPriceWei: gasPrice.toString(),
    latestBlock: latestBlock.number,
    runtimes,
    stableAnchor: {
      primaryPgaUsdX18: primaryPgaUsdX18.toString(),
      crossPgaUsdX18: crossPgaUsdX18.toString(),
      deviationBps: Number(deviationBps),
      btcdReserveWei: btcdWpga.reserveA.toString(),
    },
  };
}

const endpointReports = [];
for (const endpoint of ENDPOINTS) {
  endpointReports.push(await validateEndpoint(endpoint));
}

const report = {
  schemaVersion: 1,
  generatedAt: new Date().toISOString(),
  chainId: CHAIN_ID,
  readOnly: true,
  endpointReports,
};
const reportDirectory = path.join(process.cwd(), '.tmp');
await mkdir(reportDirectory, { recursive: true });
await writeFile(
  path.join(reportDirectory, 'pgp-candidate-validation-latest.json'),
  `${JSON.stringify(report, null, 2)}\n`,
  'utf8',
);
console.log(
  `PGP candidate validation passed on ${endpointReports.length} RPC endpoints; no transaction was signed or broadcast.`,
);
