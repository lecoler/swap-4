import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import {
  createPublicClient,
  decodeAbiParameters,
  decodeErrorResult,
  decodeFunctionResult,
  encodeAbiParameters,
  encodeFunctionData,
  getAddress,
  http,
  keccak256,
  parseAbi,
  parseAbiParameters,
  parseEther,
  stringToHex,
  toHex,
} from 'viem';
import { mainnet } from 'viem/chains';

const ROOT = process.cwd();
const HANDLER_FILE = path.join(ROOT, 'ca', 'ethereum', 'Handler.sol');
const HARNESS_FILE = path.join(
  ROOT,
  'ca',
  'ethereum',
  'test',
  'HandlerValidationHarness.sol',
);
const DEPLOYMENT_FILE = path.join(
  ROOT,
  'ca',
  'ethereum',
  'deployments',
  'ethereum-mainnet.json',
);
const MIGRATION_FILE = path.join(
  ROOT,
  'ca',
  'ethereum',
  'migrations',
  'handler-price-v2-mainnet.json',
);
const TEST_HARNESS = '0x3000000000000000000000000000000000000001';
const TEST_CALLER = '0x4000000000000000000000000000000000000001';
const TEST_HANDLER = '0x5000000000000000000000000000000000000001';
const TEST_OWNER = '0x6000000000000000000000000000000000000001';
const EXPECTED_OWNER = '0xAD9ed10Fac1926001FEc9F84bf39625f671bd4d1';
const VALIDATE_MIGRATION = process.argv.includes('--migration-candidate');
const MIGRATION_RECORD = VALIDATE_MIGRATION
  ? JSON.parse(fs.readFileSync(MIGRATION_FILE, 'utf8'))
  : null;
if (VALIDATE_MIGRATION && !MIGRATION_RECORD?.newHandler) {
  throw new Error('Ethereum Handler V2 migration has no recorded new Handler');
}
const DEPLOYMENT_RECORD = VALIDATE_MIGRATION
  ? {
      schemaVersion: 1,
      chainId: MIGRATION_RECORD.chainId,
      handlerAddress: MIGRATION_RECORD.newHandler.address,
      deploymentTxHash: MIGRATION_RECORD.newHandler.deploymentTxHash,
      fundingTxHash: MIGRATION_RECORD.newHandler.fundingTxHash,
    }
  : JSON.parse(fs.readFileSync(DEPLOYMENT_FILE, 'utf8'));
const DEPLOYED_HANDLER = DEPLOYMENT_RECORD.handlerAddress
  ? getAddress(DEPLOYMENT_RECORD.handlerAddress)
  : null;
const VALIDATE_CANDIDATE = process.argv.includes('--candidate');
const HANDLER_UNDER_TEST = VALIDATE_CANDIDATE ? null : DEPLOYED_HANDLER;
const TEST_PROBE = '0x7a6f5c1000000000000000000000000000000000';
const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
const LIVE_TAX_TOKEN = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
const ETHEREUM_HANDLER_TAX_SAMPLE = parseEther('0.0001');
const REQUIRE_FUNDED = process.argv.includes('--require-funded');
const WETH = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2';
const ETH_USD_ORACLE = '0x5f4eC3Df9cbd43714FE2740f5E3616155c5b8419';
const ZERO_ROUTE_HASH = `0x${'0'.repeat(64)}`;
const V2_PATH_PARAMETERS = parseAbiParameters('address[] path');
const V3_PATH_PARAMETERS = parseAbiParameters('bytes path');
const ROUTEFI_CONTRACTS = {
  quoteEngine: '0x8d0E9B200739D102EdDfcBA77cb1d702ed8D1032',
  swapExecutor: '0xE017950655792c18DA965De44394BB19eDa3d309',
};
const harnessAbi = parseAbi([
  'function runAll() payable returns (bool)',
]);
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
const oracleAbi = parseAbi([
  'function decimals() view returns (uint8)',
  'function latestRoundData() view returns (uint80 roundId,int256 answer,uint256 startedAt,uint256 updatedAt,uint80 answeredInRound)',
]);

function assert(condition, message) {
  if (!condition) throw new Error(message);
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

function compile() {
  const sourcePath = 'ca/ethereum/Handler.sol';
  const harnessPath = 'ca/ethereum/test/HandlerValidationHarness.sol';
  const input = {
    language: 'Solidity',
    sources: {
      [sourcePath]: { content: fs.readFileSync(HANDLER_FILE, 'utf8') },
      [harnessPath]: { content: fs.readFileSync(HARNESS_FILE, 'utf8') },
    },
    settings: {
      optimizer: { enabled: true, runs: 200 },
      viaIR: true,
      metadata: { appendCBOR: false },
      outputSelection: {
        '*': {
          '*': [
            'abi',
            'evm.bytecode.object',
            'evm.deployedBytecode.object',
            'evm.deployedBytecode.immutableReferences',
          ],
        },
      },
    },
  };
  const output = execFileSync(
    'cmd.exe',
    ['/d', '/s', '/c', 'pnpm dlx solc@0.8.34 --standard-json'],
    {
      input: JSON.stringify(input),
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    },
  );
  const parsed = JSON.parse(output.slice(output.indexOf('{')));
  for (const entry of parsed.errors ?? []) {
    const line = entry.formattedMessage ?? entry.message;
    if (entry.severity === 'error') throw new Error(line);
    if (
      line.includes('Contract code size')
        && line.includes('HandlerValidationHarness')
    ) {
      continue;
    }
    console.warn(line);
  }
  return {
    handler: parsed.contracts[sourcePath].Handler,
    harness:
      parsed.contracts[harnessPath].HandlerValidationHarness,
  };
}

function findAbiItem(abi, type, name) {
  return abi.find((item) => item.type === type && item.name === name);
}

function validateHandlerArtifact(handler) {
  for (const functionName of [
    'getTokenPrices',
    'getTokenPricesV2',
    'simulateTokenTaxesWithRoutes',
    'withdrawAllNative',
    'withdrawAllToken',
    'owner',
  ]) {
    assert(
      findAbiItem(handler.abi, 'function', functionName),
      `${functionName} ABI missing`,
    );
  }
  assert(
    !findAbiItem(handler.abi, 'function', 'getTokenPricesWithRoutes'),
    'obsolete getTokenPricesWithRoutes ABI must be removed',
  );
  assert(
    !findAbiItem(handler.abi, 'function', 'simulateTokenTaxes'),
    'Ethereum Handler must not expose independent-route tax simulation',
  );
  assert(
    !findAbiItem(handler.abi, 'function', 'detectTokenPoolTypes'),
    'Ethereum Handler must not expose detectTokenPoolTypes',
  );
  for (const errorName of [
    'InvalidQuoteEngine',
    'InvalidSwapExecutor',
    'InvalidTaxRequest',
    'InvalidTaxRoute',
    'Unauthorized',
    'NoNativeToWithdraw',
    'NativeTransferFailed',
    'InvalidToken',
    'NoTokenToWithdraw',
    'TokenTransferFailed',
    'TaxSimulationResult',
  ]) {
    assert(
      findAbiItem(handler.abi, 'error', errorName),
      `${errorName} ABI missing`,
    );
  }
  const runtime = `0x${handler.evm.deployedBytecode.object}`;
  const runtimeBytes = (runtime.length - 2) / 2;
  assert(runtimeBytes > 0, 'Handler runtime is empty');
  assert(
    runtimeBytes < 24_576,
    `Handler runtime exceeds EIP-170: ${runtimeBytes} bytes`,
  );
  assert(
    Object.values(
      handler.evm.deployedBytecode.immutableReferences ?? {},
    ).flat().length > 0,
    'Handler owner immutable reference missing',
  );
  return {
    creationBytes: handler.evm.bytecode.object.length / 2,
    runtimeBytes,
    runtimeHashBeforeOwnerPatch: keccak256(runtime),
  };
}

function patchImmutableReferences(compiled, addressValue) {
  const bytes = Buffer.from(compiled.evm.deployedBytecode.object, 'hex');
  const encodedAddress = Buffer.from(
    addressValue.slice(2).padStart(64, '0'),
    'hex',
  );
  const references = Object.values(
    compiled.evm.deployedBytecode.immutableReferences ?? {},
  ).flat();
  assert(references.length > 0, 'Handler owner immutable reference missing');
  for (const reference of references) {
    assert(
      reference.length === 32,
      `unexpected immutable reference length ${reference.length}`,
    );
    encodedAddress.copy(bytes, reference.start);
  }
  return `0x${bytes.toString('hex')}`;
}

function findHexData(value, seen = new Set()) {
  if (
    typeof value === 'string'
      && /^0x[0-9a-f]+$/i.test(value)
      && value.length >= 10
  ) {
    return value;
  }
  if (!value || typeof value !== 'object' || seen.has(value)) {
    return undefined;
  }
  seen.add(value);
  for (const key of ['data', 'cause', 'error', 'details']) {
    const found = findHexData(value[key], seen);
    if (found) return found;
  }
  for (const nested of Object.values(value)) {
    const found = findHexData(nested, seen);
    if (found) return found;
  }
  return undefined;
}

function loadPublicNodeEndpoint() {
  return {
    id: 'h1-publicnode',
    url: 'https://ethereum-rpc.publicnode.com',
  };
}

function getEip1967Slot(label) {
  return toHex(BigInt(keccak256(stringToHex(label))) - 1n, { size: 32 });
}

async function validateRuntime(harness) {
  const endpoint = loadPublicNodeEndpoint();
  const client = createPublicClient({
    chain: mainnet,
    transport: http(endpoint.url, { batch: false, timeout: 30_000 }),
  });
  const data = encodeFunctionData({
    abi: harnessAbi,
    functionName: 'runAll',
  });
  const result = await client.call({
    account: TEST_CALLER,
    to: TEST_HARNESS,
    data,
    value: parseEther('0.002'),
    gas: 12_000_000n,
    stateOverride: [
      {
        address: TEST_HARNESS,
        code: `0x${harness.evm.deployedBytecode.object}`,
      },
      {
        address: TEST_CALLER,
        balance: parseEther('1'),
      },
    ],
  });
  assert(result.data, 'Handler security harness returned no data');
  const passed = decodeFunctionResult({
    abi: harnessAbi,
    functionName: 'runAll',
    data: result.data,
  });
  assert(passed === true, 'Handler security harness returned false');
}

async function validateVerifiedEthereumAddresses() {
  const endpoint = loadPublicNodeEndpoint();
  const client = createPublicClient({
    chain: mainnet,
    transport: http(endpoint.url, { batch: false, timeout: 30_000 }),
  });
  const addresses = [
    WETH,
    ETH_USD_ORACLE,
    ROUTEFI_CONTRACTS.quoteEngine,
    ROUTEFI_CONTRACTS.swapExecutor,
  ];
  for (const address of addresses) {
    assert(getAddress(address) === address, `Ethereum dependency is not checksummed: ${address}`);
  }
  const codes = await Promise.all(
    addresses.map((address) => client.getBytecode({ address })),
  );
  assert(
    codes.every((code) => code && code !== '0x'),
    'a verified Ethereum dependency has empty runtime code',
  );
  const [decimals, round] = await Promise.all([
    client.readContract({
      address: ETH_USD_ORACLE,
      abi: oracleAbi,
      functionName: 'decimals',
    }),
    client.readContract({
      address: ETH_USD_ORACLE,
      abi: oracleAbi,
      functionName: 'latestRoundData',
    }),
  ]);
  const [roundId, answer, startedAt, updatedAt, answeredInRound] = round;
  assert(decimals === 8, `Ethereum ETH/USD decimals mismatch: ${decimals}`);
  assert(answer > 0n, 'Ethereum ETH/USD answer is not positive');
  assert(
    startedAt > 0n
      && updatedAt > 0n
      && answeredInRound >= roundId,
    'Ethereum ETH/USD round metadata is invalid',
  );
}

async function validateDeployedHandler(handler) {
  assert(
    DEPLOYMENT_RECORD.schemaVersion === 1
      && DEPLOYMENT_RECORD.chainId === 1,
    'Ethereum Handler deployment record has an unexpected schema or chainId',
  );
  if (!HANDLER_UNDER_TEST) {
    return { deployed: false, funded: false, balance: 0n };
  }
  assert(
    HANDLER_UNDER_TEST === DEPLOYMENT_RECORD.handlerAddress,
    `deployment Handler must use exact EIP-55 checksum: ${HANDLER_UNDER_TEST}`,
  );
  assert(
    typeof DEPLOYMENT_RECORD.deploymentTxHash === 'string'
      && /^0x[0-9a-fA-F]{64}$/.test(DEPLOYMENT_RECORD.deploymentTxHash),
    'Ethereum Handler deployment record must contain a valid deploymentTxHash',
  );
  assert(
    typeof DEPLOYMENT_RECORD.fundingTxHash === 'string'
      && /^0x[0-9a-fA-F]{64}$/.test(DEPLOYMENT_RECORD.fundingTxHash),
    'Ethereum Handler deployment record must contain a valid fundingTxHash',
  );
  const endpoint = loadPublicNodeEndpoint();
  const client = createPublicClient({
    chain: mainnet,
    transport: http(endpoint.url, { batch: false, timeout: 30_000 }),
  });
  const eip1967Slots = [
    getEip1967Slot('eip1967.proxy.implementation'),
    getEip1967Slot('eip1967.proxy.admin'),
    getEip1967Slot('eip1967.proxy.beacon'),
  ];
  const [
    chainId,
    transaction,
    receipt,
    fundingTransaction,
    fundingReceipt,
    code,
    owner,
    balance,
    ...proxySlotValues
  ] =
    await Promise.all([
      client.getChainId(),
      client.getTransaction({ hash: DEPLOYMENT_RECORD.deploymentTxHash }),
      client.getTransactionReceipt({ hash: DEPLOYMENT_RECORD.deploymentTxHash }),
      client.getTransaction({ hash: DEPLOYMENT_RECORD.fundingTxHash }),
      client.getTransactionReceipt({ hash: DEPLOYMENT_RECORD.fundingTxHash }),
      client.getBytecode({ address: HANDLER_UNDER_TEST }),
      client.readContract({
        address: HANDLER_UNDER_TEST,
        abi: parseAbi(['function owner() view returns (address)']),
        functionName: 'owner',
      }),
      client.getBalance({ address: HANDLER_UNDER_TEST }),
      ...eip1967Slots.map((slot) =>
        client.getStorageAt({ address: HANDLER_UNDER_TEST, slot })),
    ]);
  assert(chainId === 1, `deployment RPC returned unexpected chainId: ${chainId}`);
  assert(receipt.status === 'success', 'Handler deployment receipt is not successful');
  assert(transaction.to === null, 'Handler deployment transaction is not direct contract creation');
  assert(
    getAddress(transaction.from) === EXPECTED_OWNER,
    `Handler deployer mismatch: ${transaction.from}`,
  );
  assert(
    receipt.contractAddress
      && getAddress(receipt.contractAddress) === HANDLER_UNDER_TEST,
    `Handler deployment receipt address mismatch: ${receipt.contractAddress}`,
  );
  assert(fundingReceipt.status === 'success', 'Handler funding receipt is not successful');
  assert(
    fundingTransaction.to
      && getAddress(fundingTransaction.to) === HANDLER_UNDER_TEST,
    `Handler funding target mismatch: ${fundingTransaction.to}`,
  );
  assert(
    getAddress(fundingTransaction.from) === EXPECTED_OWNER,
    `Handler funder mismatch: ${fundingTransaction.from}`,
  );
  assert(
    fundingTransaction.value === ETHEREUM_HANDLER_TAX_SAMPLE
      && fundingTransaction.input === '0x',
    'Handler funding transaction must be an empty-calldata 0.0001 ETH transfer',
  );
  assert(
    keccak256(transaction.input)
      === keccak256(`0x${handler.evm.bytecode.object}`),
    'Handler deployment creation input does not match the local candidate',
  );
  assert(
    proxySlotValues.every((value) => BigInt(value ?? '0x0') === 0n),
    'deployed Handler has a non-zero EIP-1967 proxy slot',
  );
  assert(code && code !== '0x', 'deployed Handler runtime is empty');
  assert(
    keccak256(code)
      === keccak256(patchImmutableReferences(handler, EXPECTED_OWNER)),
    'deployed Handler runtime hash does not match the local candidate',
  );
  assert(
    owner === EXPECTED_OWNER,
    `deployed Handler owner mismatch: ${owner}`,
  );
  assert(
    balance === 0n || balance === ETHEREUM_HANDLER_TAX_SAMPLE,
    `deployed Handler balance must be zero before funding or exactly the 0.0001 ETH tax sample: ${balance}`,
  );
  const funded = balance === ETHEREUM_HANDLER_TAX_SAMPLE;
  if (REQUIRE_FUNDED) {
    assert(funded, 'deployed Handler has not received the required 0.0001 ETH tax sample');
  }
  return { deployed: true, funded, balance };
}

async function callBestExactInput(client, params) {
  const data = encodeFunctionData({
    abi: quoteEngineAbi,
    functionName: 'quoteBestExactInput',
    args: [params, 100],
  });
  const result = await client.call({
    to: ROUTEFI_CONTRACTS.quoteEngine,
    data,
    gas: 50_000_000n,
  });
  assert(result.data, 'direct RouteFi quote returned no data');
  const quote = decodeFunctionResult({
    abi: quoteEngineAbi,
    functionName: 'quoteBestExactInput',
    data: result.data,
  });
  assert(quote.ok && quote.amountOut > 0n, 'direct RouteFi quote was unavailable');
  return quote;
}

async function validateLiveRoutedTax(handler, deployment) {
  const endpoint = loadPublicNodeEndpoint();
  const client = createPublicClient({
    chain: mainnet,
    transport: http(endpoint.url, { batch: false, timeout: 45_000 }),
  });
  const buyParams = {
    tokenIn: ZERO_ADDRESS,
    tokenOut: LIVE_TAX_TOKEN,
    amountIn: ETHEREUM_HANDLER_TAX_SAMPLE,
    amountOut: 0n,
    feeMode: 0,
  };
  const buyQuote = await callBestExactInput(client, buyParams);
  const reverseTemplate = reverseRoute(buyQuote.route);
  const reverseHash = await client.readContract({
    address: ROUTEFI_CONTRACTS.quoteEngine,
    abi: quoteEngineAbi,
    functionName: 'hashRoute',
    args: [reverseTemplate],
  });
  const sellParams = {
    tokenIn: LIVE_TAX_TOKEN,
    tokenOut: ZERO_ADDRESS,
    amountIn: 0n,
    amountOut: 0n,
    feeMode: 1,
  };
  const sellRoute = { ...reverseTemplate, routeHash: reverseHash };
  const request = {
    base: {
      buyParams,
      sellParams,
      buyMinOut: 1n,
      sellMinOut: 1n,
      transferBps: 1000n,
      transferProbe: TEST_PROBE,
      flags: 7,
      deadline: BigInt(Math.floor(Date.now() / 1000) + 600),
    },
    buyRoute: buyQuote.route,
    sellRoute,
    buyExpectedOut: buyQuote.amountOut,
  };
  const data = encodeFunctionData({
    abi: handler.abi,
    functionName: 'simulateTokenTaxesWithRoutes',
    args: [ROUTEFI_CONTRACTS, request],
  });
  let decoded;
  const target = HANDLER_UNDER_TEST ?? TEST_HANDLER;
  const deployedBalanceBefore = HANDLER_UNDER_TEST
    ? await client.getBalance({ address: HANDLER_UNDER_TEST })
    : undefined;
  const requiresStateOverride = !HANDLER_UNDER_TEST || !deployment.funded;
  try {
    await client.call({
      account: TEST_OWNER,
      to: target,
      data,
      gas: 50_000_000n,
      ...(!requiresStateOverride
        ? {}
        : {
            stateOverride: [{
              address: target,
              ...(HANDLER_UNDER_TEST
                ? {}
                : { code: patchImmutableReferences(handler, TEST_OWNER) }),
              balance: ETHEREUM_HANDLER_TAX_SAMPLE,
            }],
          }),
    });
    throw new Error('live routed tax unexpectedly returned without TaxSimulationResult');
  } catch (error) {
    const errorData = findHexData(error);
    assert(errorData, 'live routed tax returned no revert data');
    decoded = decodeErrorResult({ abi: handler.abi, data: errorData });
  }
  assert(
    decoded.errorName === 'TaxSimulationResult',
    `live routed tax returned ${decoded.errorName}`,
  );
  if (HANDLER_UNDER_TEST) {
    const deployedBalanceAfter = await client.getBalance({ address: HANDLER_UNDER_TEST });
    assert(
      deployedBalanceBefore === deployment.balance
        && deployedBalanceAfter === deployedBalanceBefore,
      'deployed Handler live eth_call must preserve its on-chain balance',
    );
  }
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
  console.log(
    `Live Ethereum routed tax vector: statusBits=${statusBits}, failedStage=${failedStage}, `
      + `buy=${expectedBuyOut}/${actualBuyOut}, sell=${expectedSellOut}/${actualSellOut}, `
      + `transfer=${transferSent}/${transferReceived}`,
  );
  assert((Number(statusBits) & 1) !== 0, 'live routed tax buy stage failed');
  assert(expectedBuyOut > 0n && actualBuyOut > 0n, 'live routed tax buy outputs are empty');
  return {
    statusBits: Number(statusBits),
    failedStage: Number(failedStage),
    usedStateOverride: requiresStateOverride,
  };
}

async function validateLiveDeployedPrice(handler, deployment) {
  if (!HANDLER_UNDER_TEST || !deployment.funded) return null;
  const endpoint = loadPublicNodeEndpoint();
  const client = createPublicClient({
    chain: mainnet,
    transport: http(endpoint.url, { batch: false, timeout: 30_000 }),
  });
  const balanceBefore = await client.getBalance({ address: HANDLER_UNDER_TEST });
  const data = encodeFunctionData({
    abi: handler.abi,
    functionName: 'getTokenPricesV2',
    args: [ROUTEFI_CONTRACTS.quoteEngine, [WETH]],
  });
  const result = await client.call({ to: HANDLER_UNDER_TEST, data });
  assert(result.data, 'live deployed V2 price returned no data');
  const prices = decodeFunctionResult({
    abi: handler.abi,
    functionName: 'getTokenPricesV2',
    data: result.data,
  });
  const price = prices[0];
  assert(price, 'live deployed V2 price result is empty');
  assert(Number(price.status) === 1, `live deployed V2 price status is ${price.status}`);
  assert(price.priceUsdMantissa > 0n, 'live deployed V2 price mantissa is zero');
  const balanceAfter = await client.getBalance({ address: HANDLER_UNDER_TEST });
  assert(
    balanceBefore === deployment.balance && balanceAfter === balanceBefore,
    'live deployed V2 price eth_call must preserve its on-chain balance',
  );
  console.log(
    `Live Ethereum V2 WETH price: mantissa=${price.priceUsdMantissa}, exponent10=${price.priceUsdExponent10}`,
  );
  return price;
}

async function main() {
  assert(
    !(VALIDATE_CANDIDATE && REQUIRE_FUNDED),
    '--candidate cannot be combined with --require-funded',
  );
  const compiled = compile();
  const artifact = validateHandlerArtifact(compiled.handler);
  await validateVerifiedEthereumAddresses();
  const deployment = await validateDeployedHandler(compiled.handler);
  await validateRuntime(compiled.harness);
  await validateLiveDeployedPrice(compiled.handler, deployment);
  const routedTax = await validateLiveRoutedTax(compiled.handler, deployment);
  assert(
    routedTax.statusBits === 7 && routedTax.failedStage === 0,
    'routed tax vector did not complete all stages',
  );
  console.log(
    `Ethereum Handler security vectors passed (creation=${artifact.creationBytes}, runtime=${artifact.runtimeBytes})`,
  );
  console.log(
    `Deployment=${deployment.deployed ? 'verified' : 'not-recorded'}, `
      + `funding=${deployment.funded ? 'verified' : 'pending'}, `
      + `live-tax=${routedTax.usedStateOverride ? 'state-override' : 'funded-handler'}`,
  );
  console.log(`Pre-owner runtime hash: ${artifact.runtimeHashBeforeOwnerPatch}`);
  console.log('No deployment, signing, funding, or transaction broadcast performed.');
}

await main();
