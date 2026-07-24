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
const HANDLER_SOURCE_PATH = 'ca/pgp/Handler.sol';
const HARNESS_SOURCE_PATH = 'ca/pgp/test/HandlerValidationHarness.sol';
const RPC_URL = process.env.PGP_RPC_URL ?? 'https://pgpnode.pgachain.org';
const CHAIN_ID = 860621;
const TEST_HARNESS = getAddress('0x4000000000000000000000000000000000000001');
const TEST_CALLER = getAddress('0x5000000000000000000000000000000000000001');
const EXPECTED_DEPENDENCIES = {
  wpga: getAddress('0x1369a5f999618607bB0bb92892Ef69e2233F88f8'),
  fist: getAddress('0x800E5c441b84a3E809E2ec922BeEE9f32f954B11'),
  btcd: getAddress('0xF9BF836FEd97a9c9Bfe4D4c28316b9400C59Cc6B'),
  quoteEngine: getAddress('0x432A4BA28D7330317423A7F6f908557b6cFFDF1b'),
  swapExecutor: getAddress('0xa08a53d67AD7e5Ede12EE0De8c583D567dF4779e'),
  factory: getAddress('0x0f7A4EBDA3E4b70493Bc7b10E77299E4A0eF8681'),
  btcdImplementation: getAddress('0x0F0c7369887fB5d87f097803EBd9f73c34239E3a'),
  btcdProxyAdmin: getAddress('0x6dc683EC0259f58E0a7f66D3C97aa01Bc5511BF1'),
};
const EXPECTED_RUNTIME_HASHES = {
  wpga: '0x4d9d7b943857ebe84e4314e07d65e515231b67e96bcd8875c2746f4b7a226774',
  fist: '0xfcb1a15ed8a9e0a5b70b84850f4b8aadbed3305a5b49acc1c5e0ba2568739633',
  btcd: '0x4d9be648c5bf39973670d9f8b481d5d0b971e6a2db2deccc6b98cde21c5dd83e',
  quoteEngine: '0xca25e7615a64fcc402f45f12a3dcaef68835a86746fc6c88c26015297ec6a675',
  swapExecutor: '0xad65c88f2f4d3655d38aaa278453c015bba1eb2d8d58bc0af4747a06dce04303',
  factory: '0x792d12f6b0dea14e408c4bc3678819d7c1474e41784a2d37cbae0ee9ba1fa258',
  btcdImplementation: '0xf50260f0c525b3576932d0b425010404587127f47f9650284cc282ddefc10612',
  btcdProxyAdmin: '0x4e8a5693ecb0da4b8382ea10c4a2de307f3aefc5e894324ea538d420ee085cbc',
};

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function compile(handlerSource, harnessSource) {
  const input = {
    language: 'Solidity',
    sources: {
      [HANDLER_SOURCE_PATH]: { content: handlerSource },
      [HARNESS_SOURCE_PATH]: { content: harnessSource },
    },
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
      maxBuffer: 96 * 1024 * 1024,
    },
  );
  assert(result.status === 0, result.stderr || `solc exited with ${result.status}`);
  const jsonStart = result.stdout.indexOf('{');
  assert(jsonStart >= 0, 'solc did not return JSON');
  const output = JSON.parse(result.stdout.slice(jsonStart));
  const errors = (output.errors ?? []).filter((item) => item.severity === 'error');
  assert(errors.length === 0, errors.map((item) => item.formattedMessage).join('\n'));
  const handler = output.contracts?.[HANDLER_SOURCE_PATH]?.Handler;
  const harness = output.contracts?.[HARNESS_SOURCE_PATH]?.HandlerValidationHarness;
  assert(handler && harness, 'Handler or validation harness artifact is missing');
  return { handler, harness };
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
  if (payload.error) throw new Error(`${method}: ${payload.error.message}`);
  return payload.result;
}

function findAbiFunction(abi, name) {
  return abi.find((item) => item.type === 'function' && item.name === name);
}

const [handlerSource, harnessSource] = await Promise.all([
  readFile(path.join(ROOT, HANDLER_SOURCE_PATH), 'utf8'),
  readFile(path.join(ROOT, HARNESS_SOURCE_PATH), 'utf8'),
]);
const { handler, harness } = compile(handlerSource, harnessSource);
const creation = `0x${handler.evm.bytecode.object}`;
const runtime = `0x${handler.evm.deployedBytecode.object}`;
const harnessRuntime = `0x${harness.evm.deployedBytecode.object}`;

assert(Number(await rpc('eth_chainId', [])) === CHAIN_ID, 'unexpected PGP chain ID');
assert((runtime.length - 2) / 2 <= 24_576, 'Handler exceeds EIP-170 runtime limit');
assert(findAbiFunction(handler.abi, 'owner'), 'owner() is missing');
assert(findAbiFunction(handler.abi, 'withdrawAllNative'), 'native withdrawal is missing');
assert(findAbiFunction(handler.abi, 'withdrawAllToken'), 'token withdrawal is missing');
assert(findAbiFunction(handler.abi, 'getTokenPrices'), 'stable-anchor price entry is missing');
assert(
  findAbiFunction(handler.abi, 'simulateTokenTaxesWithRoutes'),
  'routed tax entry is missing',
);
assert(
  !findAbiFunction(handler.abi, 'simulateTokenTaxes'),
  'independent-route tax entry must remain disabled',
);
assert(
  !findAbiFunction(handler.abi, 'detectTokenPoolTypes'),
  'pool detection must remain disabled',
);

for (const [name, address] of Object.entries(EXPECTED_DEPENDENCIES)) {
  const code = await rpc('eth_getCode', [address, 'latest']);
  assert(code !== '0x', `${name} has no runtime`);
  assert(
    keccak256(code) === EXPECTED_RUNTIME_HASHES[name],
    `${name} runtime hash drifted`,
  );
}

const runAllData = encodeFunctionData({
  abi: harness.abi,
  functionName: 'runAll',
});
const runAllResult = await rpc('eth_call', [
  {
    from: TEST_CALLER,
    to: TEST_HARNESS,
    data: runAllData,
    value: `0x${(10_002n * 10n ** 15n).toString(16)}`,
    gas: '0x5f5e100',
  },
  'latest',
  {
    [TEST_HARNESS]: { code: harnessRuntime },
    [TEST_CALLER]: { balance: `0x${(100n * 10n ** 18n).toString(16)}` },
  },
]);
const harnessPassed = decodeFunctionResult({
  abi: harness.abi,
  functionName: 'runAll',
  data: runAllResult,
});
assert(harnessPassed === true, 'Handler validation harness returned false');

const report = {
  checkedAt: new Date().toISOString(),
  rpcUrl: RPC_URL,
  chainId: CHAIN_ID,
  compiler: {
    version: '0.8.34',
    optimizerRuns: 200,
    viaIR: true,
    evmVersion: 'paris',
    appendCBOR: false,
  },
  sourceSha256: createHash('sha256').update(handlerSource).digest('hex'),
  creation: {
    bytes: (creation.length - 2) / 2,
    hash: keccak256(creation),
  },
  runtime: {
    bytes: (runtime.length - 2) / 2,
    hash: keccak256(runtime),
  },
  harness: {
    runtimeBytes: (harnessRuntime.length - 2) / 2,
    passed: true,
  },
  capabilities: {
    stableAnchorPrice: true,
    routedTax: true,
    independentTax: false,
    poolDetection: false,
    ownerOnlyWithdrawals: true,
    prefundedTaxSampleWei: '10000000000000000000',
  },
  signedOrBroadcastTransaction: false,
};
const reportDirectory = path.join(ROOT, '.tmp');
await mkdir(reportDirectory, { recursive: true });
await writeFile(
  path.join(reportDirectory, 'pgp-handler-security-latest.json'),
  `${JSON.stringify(report, null, 2)}\n`,
);
console.log(
  `PGP Handler security harness passed; runtime=${report.runtime.bytes} bytes, `
    + `creation=${report.creation.bytes} bytes. No transaction was signed or broadcast.`,
);
