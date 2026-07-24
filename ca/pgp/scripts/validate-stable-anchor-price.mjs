import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import {
  decodeFunctionResult,
  encodeFunctionData,
  getAddress,
  keccak256,
} from 'viem';

const ROOT = process.cwd();
const SOURCE_PATH = 'ca/pgp/Handler.sol';
const SOURCE_FILE = path.join(ROOT, SOURCE_PATH);
const RPC_URL = process.env.PGP_RPC_URL ?? 'https://pgpnode.pgachain.org';
const CHAIN_ID = 860621;
const TEST_HANDLER = getAddress('0x1000000000000000000000000000000000000001');
const EMPTY_ADDRESS = getAddress('0x3000000000000000000000000000000000000001');
const ADDRESSES = {
  wpga: getAddress('0x1369a5f999618607bB0bb92892Ef69e2233F88f8'),
  fist: getAddress('0x800E5c441b84a3E809E2ec922BeEE9f32f954B11'),
  btcd: getAddress('0xF9BF836FEd97a9c9Bfe4D4c28316b9400C59Cc6B'),
  quoteEngine: getAddress('0x432A4BA28D7330317423A7F6f908557b6cFFDF1b'),
  factory: getAddress('0x0f7A4EBDA3E4b70493Bc7b10E77299E4A0eF8681'),
  btcdImplementation: getAddress('0x0F0c7369887fB5d87f097803EBd9f73c34239E3a'),
  btcdProxyAdmin: getAddress('0x6dc683EC0259f58E0a7f66D3C97aa01Bc5511BF1'),
  btcdWpgaPair: getAddress('0xe636F6646A8754Ba20842b00B2Ee8615e3014102'),
  btcdFistPair: getAddress('0x2Fb335dE451d6C87cE1DA43C101693b744C8b19C'),
  wpgaFistPair: getAddress('0x9e30E95C73df41d26a21609bbfD387A7b84759Cc'),
};
const IMPLEMENTATION_SLOT =
  '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc';
const ADMIN_SLOT =
  '0xb53127684a568b3173ae13b9f8a6016e243e63b6e8ee1178d6a717850b5d6103';
const PAIR_RESERVES_SLOT = `0x${7n.toString(16).padStart(64, '0')}`;
const PAIR_TOKEN1_SLOT = `0x${6n.toString(16).padStart(64, '0')}`;
const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
const PRICE_STATUS = {
  UNAVAILABLE: 0,
  OK: 1,
  INVALID_REQUEST: 2,
  ORACLE_UNAVAILABLE: 5,
};

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function compile(source) {
  const input = {
    language: 'Solidity',
    sources: { [SOURCE_PATH]: { content: source } },
    settings: {
      optimizer: { enabled: true, runs: 200 },
      viaIR: true,
      evmVersion: 'paris',
      metadata: { appendCBOR: false },
      outputSelection: {
        '*': {
          '*': ['abi', 'evm.bytecode', 'evm.deployedBytecode'],
        },
      },
    },
  };
  const result = spawnSync(
    'cmd.exe',
    ['/d', '/s', '/c', 'pnpm dlx solc@0.8.34 --standard-json'],
    {
      cwd: ROOT,
      input: JSON.stringify(input),
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    },
  );
  assert(result.status === 0, result.stderr || `solc exited with ${result.status}`);
  const jsonStart = result.stdout.indexOf('{');
  assert(jsonStart >= 0, 'solc did not return JSON');
  const output = JSON.parse(result.stdout.slice(jsonStart));
  const errors = (output.errors ?? []).filter((item) => item.severity === 'error');
  assert(errors.length === 0, errors.map((item) => item.formattedMessage).join('\n'));
  const handler = output.contracts?.[SOURCE_PATH]?.Handler;
  assert(handler, 'compiled Handler artifact is missing');
  return handler;
}

let rpcId = 0;
async function rpc(method, params) {
  const response = await fetch(RPC_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: 'https://app.muskswap.club',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method, params }),
  });
  assert(response.ok, `${method} HTTP ${response.status}`);
  const payload = await response.json();
  if (payload.error) {
    const error = new Error(`${method}: ${payload.error.message}`);
    error.rpcError = payload.error;
    throw error;
  }
  return payload.result;
}

function addressWord(address) {
  return `0x${address.slice(2).toLowerCase().padStart(64, '0')}`;
}

function replacePairReserves(word, reserve0, reserve1) {
  const packed = BigInt(word);
  const timestamp = packed >> 224n;
  return `0x${(
    (timestamp << 224n)
    | (reserve1 << 112n)
    | reserve0
  ).toString(16).padStart(64, '0')}`;
}

function unpackPairReserves(word) {
  const packed = BigInt(word);
  const mask112 = (1n << 112n) - 1n;
  return {
    reserve0: packed & mask112,
    reserve1: (packed >> 112n) & mask112,
  };
}

function codeOverride(runtime, extra = {}) {
  return {
    [TEST_HANDLER]: { code: runtime },
    ...extra,
  };
}

async function callPrices(abi, runtime, tokens, extraOverrides = {}) {
  const data = encodeFunctionData({
    abi,
    functionName: 'getTokenPrices',
    args: [ADDRESSES.quoteEngine, tokens],
  });
  const result = await rpc('eth_call', [
    { from: EMPTY_ADDRESS, to: TEST_HANDLER, data },
    'latest',
    codeOverride(runtime, extraOverrides),
  ]);
  return decodeFunctionResult({
    abi,
    functionName: 'getTokenPrices',
    data: result,
  });
}

function assertAnchorUnavailable(results, label) {
  assert(results.length > 0, `${label}: missing result`);
  assert(
    results.every((item) => Number(item.status) === PRICE_STATUS.ORACLE_UNAVAILABLE),
    `${label}: expected fail-closed anchor status`,
  );
  assert(
    results.every((item) => item.priceUsdX18 === 0n),
    `${label}: unavailable anchor leaked a price`,
  );
}

const source = await readFile(SOURCE_FILE, 'utf8');
const artifact = compile(source);
const creation = `0x${artifact.evm.bytecode.object}`;
const runtime = `0x${artifact.evm.deployedBytecode.object}`;
const chainId = Number(await rpc('eth_chainId', []));
assert(chainId === CHAIN_ID, `expected chainId ${CHAIN_ID}, got ${chainId}`);
assert((runtime.length - 2) / 2 <= 24_576, 'Handler exceeds EIP-170 runtime limit');

const baseline = await callPrices(
  artifact.abi,
  runtime,
  [ZERO_ADDRESS, ADDRESSES.wpga, ADDRESSES.btcd, ADDRESSES.fist],
);
assert(baseline.length === 4, 'baseline result length mismatch');
assert(
  baseline.every((item) => Number(item.status) === PRICE_STATUS.OK),
  'baseline stable-anchor matrix is not fully available',
);
assert(baseline[0].priceUsdX18 > 0n, 'PGA price is zero');
assert(baseline[0].priceUsdX18 === baseline[1].priceUsdX18, 'PGA/WPGA price mismatch');
assert(baseline[2].priceUsdX18 === 10n ** 18n, 'BTCD trust anchor is not 1e18');
assert(baseline[3].priceUsdX18 > 0n, 'FIST display price is zero');

const isolated = await callPrices(
  artifact.abi,
  runtime,
  [ZERO_ADDRESS, EMPTY_ADDRESS, ADDRESSES.btcd],
);
assert(Number(isolated[0].status) === PRICE_STATUS.OK, 'valid item failed isolation');
assert(
  Number(isolated[1].status) === PRICE_STATUS.INVALID_REQUEST,
  'no-runtime token was not rejected per item',
);
assert(Number(isolated[2].status) === PRICE_STATUS.OK, 'later item failed isolation');

for (const [label, address] of [
  ['BTCD proxy runtime drift', ADDRESSES.btcd],
  ['BTCD implementation runtime drift', ADDRESSES.btcdImplementation],
  ['BTCD ProxyAdmin runtime drift', ADDRESSES.btcdProxyAdmin],
  ['Factory runtime drift', ADDRESSES.factory],
]) {
  const results = await callPrices(
    artifact.abi,
    runtime,
    [ZERO_ADDRESS, ADDRESSES.btcd],
    { [address]: { code: '0x00' } },
  );
  assertAnchorUnavailable(results, label);
}

for (const [label, slot] of [
  ['BTCD implementation slot drift', IMPLEMENTATION_SLOT],
  ['BTCD admin slot drift', ADMIN_SLOT],
]) {
  const results = await callPrices(
    artifact.abi,
    runtime,
    [ZERO_ADDRESS],
    {
      [ADDRESSES.btcd]: {
        stateDiff: { [slot]: addressWord(EMPTY_ADDRESS) },
      },
    },
  );
  assertAnchorUnavailable(results, label);
}

const mainReservesWord = await rpc('eth_getStorageAt', [
  ADDRESSES.btcdWpgaPair,
  PAIR_RESERVES_SLOT,
  'latest',
]);
const mainReserves = unpackPairReserves(mainReservesWord);
const lowLiquidity = replacePairReserves(
  mainReservesWord,
  mainReserves.reserve0,
  99_999n * 10n ** 18n,
);
assertAnchorUnavailable(
  await callPrices(artifact.abi, runtime, [ZERO_ADDRESS], {
    [ADDRESSES.btcdWpgaPair]: {
      stateDiff: { [PAIR_RESERVES_SLOT]: lowLiquidity },
    },
  }),
  'low BTCD liquidity',
);
assertAnchorUnavailable(
  await callPrices(artifact.abi, runtime, [ZERO_ADDRESS], {
    [ADDRESSES.btcdWpgaPair]: {
      stateDiff: {
        [PAIR_RESERVES_SLOT]: replacePairReserves(
          mainReservesWord,
          0n,
          mainReserves.reserve1,
        ),
      },
    },
  }),
  'zero reserve',
);
assertAnchorUnavailable(
  await callPrices(artifact.abi, runtime, [ZERO_ADDRESS], {
    [ADDRESSES.btcdWpgaPair]: {
      stateDiff: { [PAIR_TOKEN1_SLOT]: addressWord(ADDRESSES.fist) },
    },
  }),
  'wrong pair tokens',
);

const crossReservesWord = await rpc('eth_getStorageAt', [
  ADDRESSES.wpgaFistPair,
  PAIR_RESERVES_SLOT,
  'latest',
]);
const crossReserves = unpackPairReserves(crossReservesWord);
assertAnchorUnavailable(
  await callPrices(artifact.abi, runtime, [ZERO_ADDRESS], {
    [ADDRESSES.wpgaFistPair]: {
      stateDiff: {
        [PAIR_RESERVES_SLOT]: replacePairReserves(
          crossReservesWord,
          crossReserves.reserve0,
          crossReserves.reserve1 * 2n,
        ),
      },
    },
  }),
  'cross-pool deviation',
);

const report = {
  checkedAt: new Date().toISOString(),
  rpcUrl: RPC_URL,
  chainId,
  sourceSha256: createHash('sha256').update(source).digest('hex'),
  compiler: {
    version: '0.8.34',
    optimizerRuns: 200,
    viaIR: true,
    evmVersion: 'paris',
    appendCBOR: false,
  },
  creation: {
    bytes: (creation.length - 2) / 2,
    hash: keccak256(creation),
  },
  runtime: {
    bytes: (runtime.length - 2) / 2,
    hash: keccak256(runtime),
  },
  baseline: baseline.map((item) => ({
    status: Number(item.status),
    source: Number(item.source),
    priceUsdX18: item.priceUsdX18.toString(),
    quoteSpotDeviationBps: item.quoteSpotDeviationBps.toString(),
  })),
  gates: [
    'runtime drift',
    'implementation/admin slot drift',
    'minimum BTCD liquidity',
    'zero reserve',
    'pair token relation',
    'cross-pool deviation',
    'per-item isolation',
  ],
  signedOrBroadcastTransaction: false,
};
const reportDirectory = path.join(ROOT, '.tmp');
await mkdir(reportDirectory, { recursive: true });
await writeFile(
  path.join(reportDirectory, 'pgp-handler-stable-anchor-latest.json'),
  `${JSON.stringify(report, null, 2)}\n`,
);
console.log(
  `PGP stable-anchor Handler passed: PGA=${baseline[0].priceUsdX18}, `
    + `BTCD=${baseline[2].priceUsdX18}, runtime=${report.runtime.bytes} bytes. `
    + 'No transaction was signed or broadcast.',
);
