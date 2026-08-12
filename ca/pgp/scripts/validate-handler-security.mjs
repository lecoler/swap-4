import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import {
  decodeAbiParameters,
  decodeErrorResult,
  decodeFunctionResult,
  encodeAbiParameters,
  encodeFunctionData,
  getAddress,
  getContractAddress,
  keccak256,
  parseAbiParameters,
} from 'viem';

import {
  parsePgpHandlerDeployment,
  readPgpHandlerDeployment,
} from './handler-deployment-config.mjs';

const ROOT = process.cwd();
const HANDLER_SOURCE_PATH = 'ca/pgp/Handler.sol';
const HARNESS_SOURCE_PATH = 'ca/pgp/test/HandlerValidationHarness.sol';
const MIGRATION_SOURCE_PATH = 'ca/pgp/migrations/handler-price-v2-mainnet.json';
const RPC_URL = process.env.PGP_RPC_URL ?? 'https://pgpnode.pgachain.org';
const CHAIN_ID = 860621;
const TEST_HARNESS = getAddress('0x4000000000000000000000000000000000000001');
const TEST_CALLER = getAddress('0x5000000000000000000000000000000000000001');
const TEST_PROBE = getAddress('0x6000000000000000000000000000000000000001');
const CANDIDATE_ONLY = process.argv.includes('--candidate');
const VALIDATE_MIGRATION = process.argv.includes('--migration-candidate');
const REQUIRE_FUNDED = process.argv.includes('--require-funded');
const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
const ZERO_ROUTE_HASH = `0x${'0'.repeat(64)}`;
const TAX_SAMPLE = 10n * 10n ** 18n;
const V2_PATH_PARAMETERS = parseAbiParameters('address[] path');
const V3_PATH_PARAMETERS = parseAbiParameters('bytes path');
const ZERO_STORAGE = `0x${'0'.repeat(64)}`;
const EIP1967_SLOTS = {
  implementation:
    '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc',
  admin:
    '0xb53127684a568b3173ae13b9f8a6016e243e63b6e8ee1178d6a717850b5d6103',
  beacon:
    '0xa3f0ad74e5423aebfd80d3ef4346578335a9a72aeaee59ff6cb3582b35133d50',
};
const EXPECTED_DEPENDENCIES = {
  wpga: getAddress('0x1369a5f999618607bB0bb92892Ef69e2233F88f8'),
  fist: getAddress('0x800E5c441b84a3E809E2ec922BeEE9f32f954B11'),
  btcd: getAddress('0xF9BF836FEd97a9c9Bfe4D4c28316b9400C59Cc6B'),
  quoteEngine: getAddress('0x297322d895026FAEf94f3C0d2581685cBA470a8A'),
  swapExecutor: getAddress('0x4e5F22A5f904DA446113D6F489169fc488F523D4'),
  factory: getAddress('0x0f7A4EBDA3E4b70493Bc7b10E77299E4A0eF8681'),
  btcdImplementation: getAddress('0x0F0c7369887fB5d87f097803EBd9f73c34239E3a'),
  btcdProxyAdmin: getAddress('0x6dc683EC0259f58E0a7f66D3C97aa01Bc5511BF1'),
};
const EXPECTED_RUNTIME_HASHES = {
  wpga: '0x4d9d7b943857ebe84e4314e07d65e515231b67e96bcd8875c2746f4b7a226774',
  fist: '0xfcb1a15ed8a9e0a5b70b84850f4b8aadbed3305a5b49acc1c5e0ba2568739633',
  btcd: '0x4d9be648c5bf39973670d9f8b481d5d0b971e6a2db2deccc6b98cde21c5dd83e',
  quoteEngine: '0x70bddded4e1914c9f2cb7b27d44e532730cc0e42ce4d19875ae332af05229e2d',
  swapExecutor: '0xbaebbdb702858d7a67cfd369385fed2859c71c07d3cb2533743813648231c4a1',
  factory: '0x792d12f6b0dea14e408c4bc3678819d7c1474e41784a2d37cbae0ee9ba1fa258',
  btcdImplementation: '0xf50260f0c525b3576932d0b425010404587127f47f9650284cc282ddefc10612',
  btcdProxyAdmin: '0x4e8a5693ecb0da4b8382ea10c4a2de307f3aefc5e894324ea538d420ee085cbc',
};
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
    outputs: [
      { name: 'result', type: 'tuple', components: quoteResultComponents },
    ],
  },
];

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
async function rpcPayload(method, params) {
  const response = await fetch(RPC_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: 'https://app.muskswap.club',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method, params }),
  });
  assert(response.ok, `${method} HTTP ${response.status}`);
  return response.json();
}

async function rpc(method, params) {
  const payload = await rpcPayload(method, params);
  if (payload.error) throw new Error(`${method}: ${payload.error.message}`);
  return payload.result;
}

function sameAddress(left, right) {
  return left.toLowerCase() === right.toLowerCase();
}

function reverseAdapterData(leg) {
  if (Number(leg.protocolType) === 0) {
    const [path] = decodeAbiParameters(V2_PATH_PARAMETERS, leg.adapterData);
    assert(
      path.length === 2
        && sameAddress(path[0], leg.tokenIn)
        && sameAddress(path[1], leg.tokenOut),
      'live V2 adapterData is not a canonical single-hop path',
    );
    return encodeAbiParameters(V2_PATH_PARAMETERS, [[path[1], path[0]]]);
  }
  if (Number(leg.protocolType) === 1) {
    const [path] = decodeAbiParameters(V3_PATH_PARAMETERS, leg.adapterData);
    const raw = path.slice(2);
    assert(raw.length === 86, 'live V3 adapterData is not a single-hop path');
    const tokenIn = `0x${raw.slice(0, 40)}`;
    const feeHex = raw.slice(40, 46);
    const tokenOut = `0x${raw.slice(46)}`;
    assert(
      sameAddress(tokenIn, leg.tokenIn)
        && sameAddress(tokenOut, leg.tokenOut)
        && Number.parseInt(feeHex, 16) === Number(leg.fee),
      'live V3 adapterData does not match the route leg',
    );
    return encodeAbiParameters(
      V3_PATH_PARAMETERS,
      [`0x${raw.slice(46)}${feeHex}${raw.slice(0, 40)}`],
    );
  }
  throw new Error(`live tax route uses unsupported protocolType=${leg.protocolType}`);
}

function reverseRoute(route) {
  assert(
    route.legs.length > 0
      && route.legs.length <= 4
      && Number(route.poolHopCount) === route.legs.length
      && route.legs.every((leg) => Number(leg.poolHops) === 1),
    'live tax route is not a supported direct-reversal shape',
  );
  return {
    legs: [...route.legs].reverse().map((leg) => ({
      ...leg,
      tokenIn: leg.tokenOut,
      tokenOut: leg.tokenIn,
      adapterData: reverseAdapterData(leg),
    })),
    poolHopCount: route.poolHopCount,
    routeHash: ZERO_ROUTE_HASH,
  };
}

function findAbiFunction(abi, name) {
  return abi.find((item) => item.type === 'function' && item.name === name);
}

function patchImmutableOwner(handler, owner) {
  const runtimeBytes = Buffer.from(handler.evm.deployedBytecode.object, 'hex');
  const encodedOwner = Buffer.from(owner.slice(2).padStart(64, '0'), 'hex');
  const references = Object.values(
    handler.evm.deployedBytecode.immutableReferences ?? {},
  ).flat();
  assert(references.length > 0, 'Handler owner immutable reference is missing');
  for (const reference of references) {
    assert(reference.length === 32, 'unexpected owner immutable reference length');
    encodedOwner.copy(runtimeBytes, reference.start);
  }
  return `0x${runtimeBytes.toString('hex')}`;
}

async function validateDeployment(handler, creation) {
  if (CANDIDATE_ONLY) return null;
  let deployment;
  if (VALIDATE_MIGRATION) {
    const migration = JSON.parse(
      await readFile(path.join(ROOT, MIGRATION_SOURCE_PATH), 'utf8'),
    );
    assert(migration.newHandler, 'PGP Handler V2 migration has no recorded new Handler');
    deployment = parsePgpHandlerDeployment({
      schemaVersion: 1,
      chainId: migration.chainId,
      handlerAddress: migration.newHandler.address,
      deploymentTxHash: migration.newHandler.deploymentTxHash,
      fundingTxHash: migration.newHandler.fundingTxHash,
    });
  } else {
    deployment = readPgpHandlerDeployment();
  }
  assert(
    deployment.handlerAddress,
    'PGP Handler deployment record is empty; use --candidate before deployment',
  );
  const [
    transaction,
    receipt,
    runtime,
    balanceHex,
    implementationSlot,
    adminSlot,
    beaconSlot,
  ] = await Promise.all([
    rpc('eth_getTransactionByHash', [deployment.deploymentTxHash]),
    rpc('eth_getTransactionReceipt', [deployment.deploymentTxHash]),
    rpc('eth_getCode', [deployment.handlerAddress, 'latest']),
    rpc('eth_getBalance', [deployment.handlerAddress, 'latest']),
    rpc('eth_getStorageAt', [
      deployment.handlerAddress,
      EIP1967_SLOTS.implementation,
      'latest',
    ]),
    rpc('eth_getStorageAt', [
      deployment.handlerAddress,
      EIP1967_SLOTS.admin,
      'latest',
    ]),
    rpc('eth_getStorageAt', [
      deployment.handlerAddress,
      EIP1967_SLOTS.beacon,
      'latest',
    ]),
  ]);
  assert(transaction, 'deployment transaction is missing');
  assert(receipt, 'deployment receipt is missing');
  assert(transaction.to === null, 'deployment transaction is not contract creation');
  assert(receipt.status === '0x1', 'deployment transaction failed');
  assert(
    getAddress(receipt.contractAddress) === deployment.handlerAddress,
    'deployment receipt contract address mismatch',
  );
  const owner = getAddress(transaction.from);
  assert(
    getContractAddress({ from: owner, nonce: BigInt(transaction.nonce) })
      === deployment.handlerAddress,
    'deployer/nonce does not derive the recorded Handler address',
  );
  assert(transaction.input === creation, 'deployment creation bytecode mismatch');
  const expectedRuntime = patchImmutableOwner(handler, owner);
  assert(runtime === expectedRuntime, 'deployed Handler runtime mismatch');
  assert(implementationSlot === ZERO_STORAGE, 'Handler implementation slot is not zero');
  assert(adminSlot === ZERO_STORAGE, 'Handler admin slot is not zero');
  assert(beaconSlot === ZERO_STORAGE, 'Handler beacon slot is not zero');

  const ownerData = encodeFunctionData({
    abi: handler.abi,
    functionName: 'owner',
  });
  const ownerResult = await rpc('eth_call', [
    { to: deployment.handlerAddress, data: ownerData },
    'latest',
  ]);
  const onchainOwner = getAddress(
    decodeFunctionResult({
      abi: handler.abi,
      functionName: 'owner',
      data: ownerResult,
    }),
  );
  assert(onchainOwner === owner, 'immutable owner does not match deployer');

  const priceData = encodeFunctionData({
    abi: handler.abi,
    functionName: 'getTokenPrices',
    args: [
      EXPECTED_DEPENDENCIES.quoteEngine,
      [
        '0x0000000000000000000000000000000000000000',
        EXPECTED_DEPENDENCIES.btcd,
      ],
    ],
  });
  const priceResult = await rpc('eth_call', [
    { from: TEST_CALLER, to: deployment.handlerAddress, data: priceData },
    'latest',
  ]);
  const prices = decodeFunctionResult({
    abi: handler.abi,
    functionName: 'getTokenPrices',
    data: priceResult,
  });
  assert(
    prices.length === 2
      && Number(prices[0].status) === 1
      && prices[0].priceUsdX18 > 0n
      && Number(prices[1].status) === 1
      && prices[1].priceUsdX18 === 10n ** 18n,
    'deployed stable-anchor price matrix failed',
  );

  const priceV2Data = encodeFunctionData({
    abi: handler.abi,
    functionName: 'getTokenPricesV2',
    args: [
      EXPECTED_DEPENDENCIES.quoteEngine,
      [ZERO_ADDRESS, EXPECTED_DEPENDENCIES.btcd],
    ],
  });
  const priceV2Result = await rpc('eth_call', [
    { from: TEST_CALLER, to: deployment.handlerAddress, data: priceV2Data },
    'latest',
  ]);
  const pricesV2 = decodeFunctionResult({
    abi: handler.abi,
    functionName: 'getTokenPricesV2',
    data: priceV2Result,
  });
  assert(
    pricesV2.length === 2
      && Number(pricesV2[0].status) === 1
      && pricesV2[0].priceUsdMantissa > 0n
      && Number(pricesV2[1].status) === 1
      && pricesV2[1].priceUsdMantissa > 0n,
    'deployed scientific stable-anchor price matrix failed',
  );

  const balanceAfterPrice = BigInt(
    await rpc('eth_getBalance', [deployment.handlerAddress, 'latest']),
  );

  const balance = BigInt(balanceHex);
  assert(
    balanceAfterPrice === balance,
    'deployed Handler price eth_call changed its on-chain balance',
  );
  const funded = deployment.fundingTxHash !== null;
  if (funded) {
    const [fundingTransaction, fundingReceipt] = await Promise.all([
      rpc('eth_getTransactionByHash', [deployment.fundingTxHash]),
      rpc('eth_getTransactionReceipt', [deployment.fundingTxHash]),
    ]);
    assert(fundingTransaction, 'funding transaction is missing');
    assert(fundingReceipt, 'funding receipt is missing');
    assert(fundingReceipt.status === '0x1', 'funding transaction failed');
    assert(
      getAddress(fundingTransaction.to) === deployment.handlerAddress
        && getAddress(fundingReceipt.to) === deployment.handlerAddress,
      'funding target does not match the Handler',
    );
    assert(
      getAddress(fundingTransaction.from) === owner
        && getAddress(fundingReceipt.from) === owner,
      'funding sender does not match the Handler owner',
    );
    assert(
      BigInt(fundingTransaction.value) === TAX_SAMPLE
        && fundingTransaction.input === '0x',
      'funding must be an empty-calldata 10 PGA native transfer',
    );
  }
  assert(
    funded ? balance === TAX_SAMPLE : balance === 0n,
    funded
      ? `funded Handler balance must be exactly 10 PGA: ${balance}`
      : `unfunded Handler balance must remain zero: ${balance}`,
  );
  if (REQUIRE_FUNDED) {
    assert(funded, 'deployed Handler has not received the required 10 PGA tax sample');
  }
  return {
    handlerAddress: deployment.handlerAddress,
    deploymentTxHash: deployment.deploymentTxHash,
    fundingTxHash: deployment.fundingTxHash,
    deployer: owner,
    owner: onchainOwner,
    funded,
    balanceWei: balance.toString(),
    creationHash: keccak256(transaction.input),
    runtimeHash: keccak256(runtime),
    nonProxy: true,
    stableAnchorPricePassed: true,
    scientificPricePassed: true,
  };
}

async function quoteBestExactInput(params) {
  const data = encodeFunctionData({
    abi: quoteEngineAbi,
    functionName: 'quoteBestExactInput',
    args: [params, 100],
  });
  const result = await rpc('eth_call', [
    {
      to: EXPECTED_DEPENDENCIES.quoteEngine,
      data,
      gas: '0x2faf080',
    },
    'latest',
  ]);
  const quote = decodeFunctionResult({
    abi: quoteEngineAbi,
    functionName: 'quoteBestExactInput',
    data: result,
  });
  assert(quote.ok && quote.amountOut > 0n, 'direct RouteFi quote was unavailable');
  return quote;
}

async function validateLiveRoutedTax(handler, deployment) {
  if (CANDIDATE_ONLY) return null;
  const buyParams = {
    tokenIn: ZERO_ADDRESS,
    tokenOut: EXPECTED_DEPENDENCIES.fist,
    amountIn: TAX_SAMPLE,
    amountOut: 0n,
    feeMode: 0,
  };
  const buyQuote = await quoteBestExactInput(buyParams);
  const reverseTemplate = reverseRoute(buyQuote.route);
  const hashData = encodeFunctionData({
    abi: quoteEngineAbi,
    functionName: 'hashRoute',
    args: [reverseTemplate],
  });
  const hashResult = await rpc('eth_call', [
    { to: EXPECTED_DEPENDENCIES.quoteEngine, data: hashData },
    'latest',
  ]);
  const reverseHash = decodeFunctionResult({
    abi: quoteEngineAbi,
    functionName: 'hashRoute',
    data: hashResult,
  });
  const request = {
    base: {
      buyParams,
      sellParams: {
        tokenIn: EXPECTED_DEPENDENCIES.fist,
        tokenOut: ZERO_ADDRESS,
        amountIn: 0n,
        amountOut: 0n,
        feeMode: 1,
      },
      buyMinOut: 1n,
      sellMinOut: 1n,
      transferBps: 1000n,
      transferProbe: TEST_PROBE,
      flags: 7,
      deadline: BigInt(Math.floor(Date.now() / 1000) + 600),
    },
    buyRoute: buyQuote.route,
    sellRoute: { ...reverseTemplate, routeHash: reverseHash },
    buyExpectedOut: buyQuote.amountOut,
  };
  const data = encodeFunctionData({
    abi: handler.abi,
    functionName: 'simulateTokenTaxesWithRoutes',
    args: [
      {
        quoteEngine: EXPECTED_DEPENDENCIES.quoteEngine,
        swapExecutor: EXPECTED_DEPENDENCIES.swapExecutor,
      },
      request,
    ],
  });
  const balanceBefore = BigInt(
    await rpc('eth_getBalance', [deployment.handlerAddress, 'latest']),
  );
  const payload = await rpcPayload('eth_call', [
    {
      from: deployment.owner,
      to: deployment.handlerAddress,
      data,
      gas: '0x2faf080',
    },
    'latest',
  ]);
  assert(payload.error, 'live routed tax unexpectedly returned without TaxSimulationResult');
  const errorData = typeof payload.error.data === 'string'
    ? payload.error.data
    : payload.error.data?.data;
  assert(errorData, 'live routed tax returned no revert data');
  const decoded = decodeErrorResult({ abi: handler.abi, data: errorData });
  assert(
    decoded.errorName === 'TaxSimulationResult',
    `live routed tax returned ${decoded.errorName}`,
  );
  const [
    statusBits,
    failedStage,
    expectedBuyOut,
    actualBuyOut,
    expectedSellOut,
    actualSellOut,
    transferSent,
    transferReceived,
  ] = decoded.args;
  const balanceAfter = BigInt(
    await rpc('eth_getBalance', [deployment.handlerAddress, 'latest']),
  );
  assert(
    balanceBefore === TAX_SAMPLE && balanceAfter === balanceBefore,
    'deployed Handler live eth_call changed or did not use the exact funded balance',
  );
  assert(
    Number(statusBits) === 7 && Number(failedStage) === 0,
    `live routed tax failed: statusBits=${statusBits}, failedStage=${failedStage}`,
  );
  assert(
    expectedBuyOut > 0n
      && actualBuyOut > 0n
      && expectedSellOut > 0n
      && actualSellOut > 0n
      && transferSent > 0n
      && transferReceived > 0n,
    'live routed tax returned an empty stage result',
  );
  return {
    token: EXPECTED_DEPENDENCIES.fist,
    buyRoute: {
      legCount: buyQuote.route.legs.length,
      protocolTypes: buyQuote.route.legs.map((leg) => Number(leg.protocolType)),
      venueKeys: buyQuote.route.legs.map((leg) => leg.venueKey),
      pools: buyQuote.route.legs.map((leg) => getAddress(leg.pool)),
    },
    statusBits: Number(statusBits),
    failedStage: Number(failedStage),
    expectedBuyOut: expectedBuyOut.toString(),
    actualBuyOut: actualBuyOut.toString(),
    expectedSellOut: expectedSellOut.toString(),
    actualSellOut: actualSellOut.toString(),
    transferSent: transferSent.toString(),
    transferReceived: transferReceived.toString(),
    usedStateOverride: false,
    balancePreserved: true,
  };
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
assert(
  !(CANDIDATE_ONLY && (REQUIRE_FUNDED || VALIDATE_MIGRATION)),
  '--candidate cannot be combined with funded or migration validation',
);
assert((runtime.length - 2) / 2 <= 24_576, 'Handler exceeds EIP-170 runtime limit');
assert(findAbiFunction(handler.abi, 'owner'), 'owner() is missing');
assert(findAbiFunction(handler.abi, 'withdrawAllNative'), 'native withdrawal is missing');
assert(findAbiFunction(handler.abi, 'withdrawAllToken'), 'token withdrawal is missing');
assert(findAbiFunction(handler.abi, 'getTokenPrices'), 'stable-anchor price entry is missing');
assert(findAbiFunction(handler.abi, 'getTokenPricesV2'), 'scientific price V2 entry is missing');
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
const deployment = await validateDeployment(handler, creation);
const liveRoutedTax = await validateLiveRoutedTax(handler, deployment);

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
  deployment,
  liveRoutedTax,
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
    + `creation=${report.creation.bytes} bytes`
    + `${deployment ? `, deployed=${deployment.handlerAddress}` : ''}. `
    + 'No transaction was signed or broadcast.',
);
