import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import {
  createPublicClient,
  decodeAbiParameters,
  decodeErrorResult,
  decodeFunctionData,
  decodeFunctionResult,
  encodeAbiParameters,
  encodeFunctionData,
  formatEther,
  formatGwei,
  getAddress,
  http,
  keccak256,
  parseAbi,
  parseAbiParameters,
  parseEther,
} from 'viem';

import { robinhood } from './robinhood-chain.mjs';
import { readRobinhoodHandlerDeployment } from './handler-deployment-config.mjs';

const ROOT = process.cwd();
const HANDLER_FILE = path.join(ROOT, 'ca', 'robinhood', 'Handler.sol');
const HARNESS_FILE = path.join(
  ROOT,
  'ca',
  'robinhood',
  'test',
  'HandlerValidationHarness.sol',
);
const DEPLOYMENT_FILE = path.join(
  ROOT,
  'ca',
  'robinhood',
  'deployments',
  'robinhood-mainnet.json',
);
const RPC_CONFIG_FILE = path.join(
  ROOT,
  'src',
  'ecosystems',
  'evm',
  'config',
  'rpc-nodes.json',
);
const TEST_HARNESS = '0x3000000000000000000000000000000000001237';
const TEST_CALLER = '0x4000000000000000000000000000000000001237';
const TEST_HANDLER = '0x5000000000000000000000000000000000001237';
const TEST_OWNER = '0x6000000000000000000000000000000000001237';
const EXPECTED_OWNER = '0xAD9ed10Fac1926001FEc9F84bf39625f671bd4d1';
const DEPLOYMENT_RECORD = readRobinhoodHandlerDeployment(DEPLOYMENT_FILE);
const DEPLOYED_HANDLER = DEPLOYMENT_RECORD.handlerAddress
  ? getAddress(DEPLOYMENT_RECORD.handlerAddress)
  : null;
const VALIDATE_CANDIDATE = process.argv.includes('--candidate');
const HANDLER_UNDER_TEST = VALIDATE_CANDIDATE ? null : DEPLOYED_HANDLER;
const TEST_PROBE = '0x7a6f5c1000000000000000000000000000000000';
const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
const LIVE_TAX_TOKEN = '0xF8BC08092C06dB6148114DCf82AF881F1085f92b';
// User-provided LEVCAT V4 sample, verified on Robinhood Blockscout:
// https://robinhoodchain.blockscout.com/address/0x02C2FaEdb05cc1dDd40738a975f57d217ad33ecc
const LIVE_V4_TAX_TOKEN = '0x02C2FaEdb05cc1dDd40738a975f57d217ad33ecc';
const ROBINHOOD_HANDLER_TAX_SAMPLE = parseEther('0.0001');
const REQUIRE_FUNDED = process.argv.includes('--require-funded');
const WETH = '0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73';
const ETH_USD_ORACLE = '0x78F3556b67E17Df817D51Ef5a990cDaF09E8d3A9';
const UNISWAP_V4_POOL_MANAGER =
  '0x8366a39CC670B4001A1121B8F6A443A643e40951';
const UNISWAP_V4_STATE_VIEW =
  '0xF3334192D15450CdD385c8B70e03f9A6bD9E673b';
const ZERO_ROUTE_HASH = `0x${'0'.repeat(64)}`;
const V2_PATH_PARAMETERS = parseAbiParameters('address[] path');
const V3_PATH_PARAMETERS = parseAbiParameters('bytes path');
const ROUTEFI_CONTRACTS = {
  quoteEngine: '0xB283e38BD52551e9875ECFa29C6DfBA9c2E9a433',
  swapExecutor: '0x3a8f6D20505b8E6fA57b30270eBd6dBD0764E46f',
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
const swapExecutorFundingAbi = [
  {
    type: 'function',
    name: 'swapExactOutputWithRoute',
    stateMutability: 'payable',
    inputs: [
      { name: 'params', type: 'tuple', components: quoteParamsComponents },
      { name: 'route', type: 'tuple', components: routeComponents },
      { name: 'requestedAmountOut', type: 'uint256' },
      { name: 'maxAmountIn', type: 'uint256' },
      { name: 'recipient', type: 'address' },
      { name: 'deadline', type: 'uint256' },
    ],
    outputs: [{ name: 'amountIn', type: 'uint256' }],
  },
];
const oracleAbi = parseAbi([
  'function decimals() view returns (uint8)',
  'function latestRoundData() view returns (uint80 roundId,int256 answer,uint256 startedAt,uint256 updatedAt,uint80 answeredInRound)',
]);

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function sanitizeError(error) {
  const message = error instanceof Error
    ? error.message
    : 'unknown validation error';
  return message
    .replace(/https?:\/\/\S+/giu, '[redacted-url]')
    .replace(/0x[0-9a-fA-F]{128,}/gu, '[redacted-calldata]');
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
  const sourcePath = 'ca/robinhood/Handler.sol';
  const harnessPath = 'ca/robinhood/test/HandlerValidationHarness.sol';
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
    'simulateTokenTaxes',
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
    !findAbiItem(handler.abi, 'function', 'detectTokenPoolTypes'),
    'Robinhood Handler must not expose detectTokenPoolTypes',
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
  const creation = `0x${handler.evm.bytecode.object}`;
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
    creationBytes: (creation.length - 2) / 2,
    creationHash: keccak256(creation),
    runtimeBytes,
    runtimeHashBeforeOwnerPatch: keccak256(runtime),
    runtimeHashForExpectedOwner: keccak256(
      patchImmutableReferences(handler, EXPECTED_OWNER),
    ),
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

function loadHttpEndpoints() {
  const config = JSON.parse(fs.readFileSync(RPC_CONFIG_FILE, 'utf8'));
  const endpoints = config.chains?.['4663']?.httpNodes?.filter(
    (node) => !node.disabled && node.verifiedChainId === 4663,
  );
  assert(
    endpoints?.length >= 1 && endpoints.every((endpoint) => endpoint.url),
    'Robinhood requires an enabled, chain-verified HTTP RPC endpoint',
  );
  return endpoints;
}

function loadPublicNodeEndpoint() {
  const endpoints = loadHttpEndpoints();
  // Use the credential-free endpoint published by Robinhood. Private provider
  // URLs remain available to the application failover layer, but validation
  // errors must never risk echoing a credential-bearing URL.
  const primary = endpoints.find((node) => node.id === 'h4663-rpc');
  assert(primary, 'Robinhood official HTTP RPC is missing');
  return primary;
}

function loadSecondaryVerificationEndpoints(primary) {
  return loadHttpEndpoints().filter(
    (candidate) => candidate.id !== primary.id
      && candidate.url === 'https://rpc.mainnet.chain.robinhood.com',
  );
}

async function validateRuntime(harness) {
  const endpoint = loadPublicNodeEndpoint();
  const client = createPublicClient({
    chain: robinhood,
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

async function validateVerifiedRobinhoodAddresses() {
  const endpoint = loadPublicNodeEndpoint();
  const client = createPublicClient({
    chain: robinhood,
    transport: http(endpoint.url, { batch: false, timeout: 30_000 }),
  });
  const addresses = [
    WETH,
    ETH_USD_ORACLE,
    UNISWAP_V4_POOL_MANAGER,
    UNISWAP_V4_STATE_VIEW,
    ROUTEFI_CONTRACTS.quoteEngine,
    ROUTEFI_CONTRACTS.swapExecutor,
    LIVE_V4_TAX_TOKEN,
  ];
  for (const address of addresses) {
    assert(getAddress(address) === address, `Robinhood dependency is not checksummed: ${address}`);
  }
  const codes = await Promise.all(
    addresses.map((address) => client.getBytecode({ address })),
  );
  assert(
    codes.every((code) => code && code !== '0x'),
    'a verified Robinhood dependency has empty runtime code',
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
  assert(decimals === 8, `Robinhood ETH/USD decimals mismatch: ${decimals}`);
  assert(answer > 0n, 'Robinhood ETH/USD answer is not positive');
  assert(
    startedAt > 0n
      && updatedAt > 0n
      && answeredInRound >= roundId,
    'Robinhood ETH/USD round metadata is invalid',
  );
}

async function validateDeploymentEnvelope(handler) {
  const endpoint = loadPublicNodeEndpoint();
  const client = createPublicClient({
    chain: robinhood,
    transport: http(endpoint.url, { batch: false, timeout: 30_000 }),
  });
  const creation = `0x${handler.evm.bytecode.object}`;
  const [estimatedGas, fees] = await Promise.all([
    client.estimateGas({
      account: EXPECTED_OWNER,
      data: creation,
    }),
    client.estimateFeesPerGas(),
  ]);
  const gasLimit = (estimatedGas * 120n + 99n) / 100n;
  const maxFeePerGas = fees.maxFeePerGas ?? await client.getGasPrice();
  return {
    estimatedGas,
    gasLimit,
    maxFeePerGas,
    maxPriorityFeePerGas: fees.maxPriorityFeePerGas ?? 0n,
    maxCostWei: gasLimit * maxFeePerGas,
  };
}

function validateRouteFiFundingEnvelope(transaction, handler, funding) {
  const requestedAmount = BigInt(funding.requestedAmountWei);
  const receivedAmount = BigInt(funding.receivedAmountWei);
  assert(
    requestedAmount >= ROBINHOOD_HANDLER_TAX_SAMPLE,
    'RouteFi funding request must cover the fixed 0.0001 ETH tax sample',
  );
  assert(
    receivedAmount >= requestedAmount,
    'RouteFi funding receipt must cover the requested native amount',
  );
  assert(
    transaction.to
      && getAddress(transaction.to) === ROUTEFI_CONTRACTS.swapExecutor,
    `RouteFi funding transaction target mismatch: ${transaction.to}`,
  );
  assert(
    getAddress(transaction.from) === funding.initiator,
    `RouteFi funding initiator mismatch: ${transaction.from}`,
  );
  assert(
    transaction.value === 0n,
    'RouteFi funding transaction must not send native value to SwapExecutor',
  );

  const decoded = decodeFunctionData({
    abi: swapExecutorFundingAbi,
    data: transaction.input,
  });
  assert(
    decoded.functionName === 'swapExactOutputWithRoute',
    `RouteFi funding function mismatch: ${decoded.functionName}`,
  );
  const [params, route, requestedAmountOut, maxAmountIn, recipient] = decoded.args;
  assert(
    sameAddress(params.tokenOut, ZERO_ADDRESS)
      && params.amountIn === 0n
      && params.amountOut === requestedAmount,
    'RouteFi funding quote params must request the recorded exact native output',
  );
  assert(
    requestedAmountOut === requestedAmount && maxAmountIn > 0n,
    'RouteFi funding execution bounds do not match the recorded request',
  );
  assert(
    getAddress(recipient) === handler,
    `RouteFi funding recipient mismatch: ${recipient}`,
  );
  assert(
    route.legs.length > 0
      && Number(route.poolHopCount) > 0
      && route.routeHash !== ZERO_ROUTE_HASH,
    'RouteFi funding transaction contains an invalid Route',
  );
  return { requestedAmount, receivedAmount };
}

function collectHandlerFundingCalls(call, handler, matches = []) {
  if (!call || typeof call !== 'object') return matches;
  if (
    typeof call.to === 'string'
      && typeof call.from === 'string'
      && sameAddress(call.to, handler)
      && sameAddress(call.from, ROUTEFI_CONTRACTS.swapExecutor)
      && String(call.type).toUpperCase() === 'CALL'
      && call.input === '0x'
      && !call.error
  ) {
    matches.push(call);
  }
  for (const child of call.calls ?? []) {
    collectHandlerFundingCalls(child, handler, matches);
  }
  return matches;
}

async function validateRouteFiFundingTrace(client, handler, funding) {
  const trace = await client.request({
    method: 'debug_traceTransaction',
    params: [
      DEPLOYMENT_RECORD.fundingTxHash,
      { tracer: 'callTracer', timeout: '30s' },
    ],
  });
  assert(trace && !trace.error, 'RouteFi funding trace failed');
  const matches = collectHandlerFundingCalls(trace, handler);
  assert(
    matches.length === 1,
    `RouteFi funding trace must contain exactly one SwapExecutor-to-Handler transfer: ${matches.length}`,
  );
  assert(
    BigInt(matches[0].value ?? 0) === BigInt(funding.receivedAmountWei),
    `RouteFi funding trace amount mismatch: ${matches[0].value}`,
  );
}

async function validateDeployedHandler(handler) {
  assert(
    DEPLOYMENT_RECORD.schemaVersion === 1
      && DEPLOYMENT_RECORD.chainId === 4663,
    'Robinhood Handler deployment record has an unexpected schema or chainId',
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
    'Robinhood Handler deployment record must contain a valid deploymentTxHash',
  );
  const hasFundingTransaction =
    typeof DEPLOYMENT_RECORD.fundingTxHash === 'string'
      && /^0x[0-9a-fA-F]{64}$/.test(DEPLOYMENT_RECORD.fundingTxHash);
  assert(
    DEPLOYMENT_RECORD.fundingTxHash === null || hasFundingTransaction,
    'Robinhood Handler fundingTxHash must be null or a valid transaction hash',
  );
  assert(
    hasFundingTransaction || DEPLOYMENT_RECORD.funding === null,
    'Robinhood Handler funding metadata requires fundingTxHash',
  );
  if (REQUIRE_FUNDED) {
    assert(
      hasFundingTransaction,
      'funded validation requires a recorded fundingTxHash',
    );
  }
  const endpoint = loadPublicNodeEndpoint();
  const client = createPublicClient({
    chain: robinhood,
    transport: http(endpoint.url, { batch: false, timeout: 30_000 }),
  });
  const [
    chainId,
    transaction,
    receipt,
    code,
    owner,
    balance,
  ] =
    await Promise.all([
      client.getChainId(),
      client.getTransaction({ hash: DEPLOYMENT_RECORD.deploymentTxHash }),
      client.getTransactionReceipt({ hash: DEPLOYMENT_RECORD.deploymentTxHash }),
      client.getBytecode({ address: HANDLER_UNDER_TEST }),
      client.readContract({
        address: HANDLER_UNDER_TEST,
        abi: parseAbi(['function owner() view returns (address)']),
        functionName: 'owner',
      }),
      client.getBalance({ address: HANDLER_UNDER_TEST }),
    ]);
  assert(chainId === 4663, `deployment RPC returned unexpected chainId: ${chainId}`);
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
  assert(
    keccak256(transaction.input)
      === keccak256(`0x${handler.evm.bytecode.object}`),
    'Handler deployment creation input does not match the local candidate',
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
  let fundingVerified = false;
  let fundingKind = 'none';
  if (hasFundingTransaction) {
    const [fundingTransaction, fundingReceipt] = await Promise.all([
      client.getTransaction({ hash: DEPLOYMENT_RECORD.fundingTxHash }),
      client.getTransactionReceipt({ hash: DEPLOYMENT_RECORD.fundingTxHash }),
    ]);
    assert(fundingReceipt.status === 'success', 'Handler funding receipt is not successful');
    if (DEPLOYMENT_RECORD.funding?.kind === 'routefi-exact-output') {
      validateRouteFiFundingEnvelope(
        fundingTransaction,
        HANDLER_UNDER_TEST,
        DEPLOYMENT_RECORD.funding,
      );
      await validateRouteFiFundingTrace(
        client,
        HANDLER_UNDER_TEST,
        DEPLOYMENT_RECORD.funding,
      );
      fundingKind = DEPLOYMENT_RECORD.funding.kind;
    } else {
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
        fundingTransaction.value === ROBINHOOD_HANDLER_TAX_SAMPLE
          && fundingTransaction.input === '0x',
        'Handler direct funding must be an empty-calldata 0.0001 ETH transfer',
      );
      fundingKind = 'direct-native';
    }
    assert(
      balance >= ROBINHOOD_HANDLER_TAX_SAMPLE,
      'Handler balance is below the fixed 0.0001 ETH tax sample',
    );
    fundingVerified = true;
  }
  if (REQUIRE_FUNDED) {
    assert(
      fundingVerified,
      'deployed Handler has no verified 0.0001 ETH funding record',
    );
  }
  for (const secondaryEndpoint of loadSecondaryVerificationEndpoints(endpoint)) {
    const secondaryClient = createPublicClient({
      chain: robinhood,
      transport: http(secondaryEndpoint.url, {
        batch: false,
        timeout: 30_000,
      }),
    });
    const [
      secondaryChainId,
      secondaryTransaction,
      secondaryReceipt,
      secondaryCode,
      secondaryOwner,
      secondaryBalance,
    ] = await Promise.all([
      secondaryClient.getChainId(),
      secondaryClient.getTransaction({
        hash: DEPLOYMENT_RECORD.deploymentTxHash,
      }),
      secondaryClient.getTransactionReceipt({
        hash: DEPLOYMENT_RECORD.deploymentTxHash,
      }),
      secondaryClient.getBytecode({ address: HANDLER_UNDER_TEST }),
      secondaryClient.readContract({
        address: HANDLER_UNDER_TEST,
        abi: parseAbi(['function owner() view returns (address)']),
        functionName: 'owner',
      }),
      secondaryClient.getBalance({ address: HANDLER_UNDER_TEST }),
    ]);
    assert(
      secondaryChainId === 4663,
      `${secondaryEndpoint.id} returned unexpected chainId: ${secondaryChainId}`,
    );
    assert(
      secondaryReceipt.status === 'success'
        && secondaryReceipt.contractAddress
        && getAddress(secondaryReceipt.contractAddress) === HANDLER_UNDER_TEST,
      `${secondaryEndpoint.id} deployment receipt mismatch`,
    );
    assert(
      secondaryTransaction.to === null
        && keccak256(secondaryTransaction.input)
          === keccak256(`0x${handler.evm.bytecode.object}`),
      `${secondaryEndpoint.id} deployment creation input mismatch`,
    );
    assert(
      secondaryCode && keccak256(secondaryCode) === keccak256(code),
      `${secondaryEndpoint.id} Handler runtime mismatch`,
    );
    assert(
      secondaryOwner === owner && secondaryBalance === balance,
      `${secondaryEndpoint.id} Handler owner or balance mismatch`,
    );
    if (hasFundingTransaction) {
      const [secondaryFunding, secondaryFundingReceipt] = await Promise.all([
        secondaryClient.getTransaction({
          hash: DEPLOYMENT_RECORD.fundingTxHash,
        }),
        secondaryClient.getTransactionReceipt({
          hash: DEPLOYMENT_RECORD.fundingTxHash,
        }),
      ]);
      assert(
        secondaryFundingReceipt.status === 'success',
        `${secondaryEndpoint.id} funding receipt mismatch`,
      );
      if (DEPLOYMENT_RECORD.funding?.kind === 'routefi-exact-output') {
        validateRouteFiFundingEnvelope(
          secondaryFunding,
          HANDLER_UNDER_TEST,
          DEPLOYMENT_RECORD.funding,
        );
      } else {
        assert(
          secondaryFunding.to
            && getAddress(secondaryFunding.to) === HANDLER_UNDER_TEST
            && getAddress(secondaryFunding.from) === EXPECTED_OWNER
            && secondaryFunding.value === ROBINHOOD_HANDLER_TAX_SAMPLE
            && secondaryFunding.input === '0x',
          `${secondaryEndpoint.id} direct funding transaction mismatch`,
        );
      }
    }
  }
  return {
    deployed: true,
    funded: fundingVerified,
    fundingKind,
    balance,
    unrecordedBalance: !hasFundingTransaction && balance > 0n,
  };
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
    chain: robinhood,
    transport: http(endpoint.url, { batch: false, timeout: 45_000 }),
  });
  const buyParams = {
    tokenIn: ZERO_ADDRESS,
    tokenOut: LIVE_TAX_TOKEN,
    amountIn: ROBINHOOD_HANDLER_TAX_SAMPLE,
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
              balance: ROBINHOOD_HANDLER_TAX_SAMPLE,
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
    `Live Robinhood routed tax vector: statusBits=${statusBits}, failedStage=${failedStage}, `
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

async function validateLiveV4Tax(handler, deployment) {
  const endpoint = loadPublicNodeEndpoint();
  const client = createPublicClient({
    chain: robinhood,
    transport: http(endpoint.url, { batch: false, timeout: 45_000 }),
  });
  const request = {
    buyParams: {
      tokenIn: ZERO_ADDRESS,
      tokenOut: LIVE_V4_TAX_TOKEN,
      amountIn: ROBINHOOD_HANDLER_TAX_SAMPLE,
      amountOut: 0n,
      feeMode: 0,
    },
    sellParams: {
      tokenIn: LIVE_V4_TAX_TOKEN,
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
  };
  const data = encodeFunctionData({
    abi: handler.abi,
    functionName: 'simulateTokenTaxes',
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
              balance: ROBINHOOD_HANDLER_TAX_SAMPLE,
            }],
          }),
    });
    throw new Error('live V4 tax unexpectedly returned without TaxSimulationResult');
  } catch (error) {
    const errorData = findHexData(error);
    assert(errorData, 'live V4 tax returned no revert data');
    decoded = decodeErrorResult({ abi: handler.abi, data: errorData });
  }
  assert(
    decoded.errorName === 'TaxSimulationResult',
    `live V4 tax returned ${decoded.errorName}`,
  );
  if (HANDLER_UNDER_TEST) {
    const deployedBalanceAfter = await client.getBalance({ address: HANDLER_UNDER_TEST });
    assert(
      deployedBalanceBefore === deployment.balance
        && deployedBalanceAfter === deployedBalanceBefore,
      'deployed Handler live V4 eth_call must preserve its on-chain balance',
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
    `Live Robinhood V4 tax vector: token=${LIVE_V4_TAX_TOKEN}, `
      + `statusBits=${statusBits}, failedStage=${failedStage}, `
      + `buy=${expectedBuyOut}/${actualBuyOut}, sell=${expectedSellOut}/${actualSellOut}, `
      + `transfer=${transferSent}/${transferReceived}`,
  );
  assert(
    Number(statusBits) === 7 && Number(failedStage) === 0,
    'live V4 tax vector did not complete all stages',
  );
  assert(
    expectedBuyOut > 0n
      && actualBuyOut > 0n
      && expectedSellOut > 0n
      && actualSellOut > 0n,
    'live V4 tax outputs are empty',
  );
  assert(
    transferSent > 0n && transferReceived > 0n,
    'live V4 tax transfer outputs are empty',
  );
  return { usedStateOverride: requiresStateOverride };
}

async function main() {
  assert(
    !(VALIDATE_CANDIDATE && REQUIRE_FUNDED),
    '--candidate cannot be combined with --require-funded',
  );
  assert(
    VALIDATE_CANDIDATE || DEPLOYED_HANDLER,
    'Robinhood Handler is not recorded; use --candidate before deployment',
  );
  const compiled = compile();
  const artifact = validateHandlerArtifact(compiled.handler);
  await validateVerifiedRobinhoodAddresses();
  const deploymentEnvelope = await validateDeploymentEnvelope(compiled.handler);
  const deployment = await validateDeployedHandler(compiled.handler);
  await validateRuntime(compiled.harness);
  const routedTax = await validateLiveRoutedTax(compiled.handler, deployment);
  const v4Tax = await validateLiveV4Tax(compiled.handler, deployment);
  assert(
    routedTax.statusBits === 7 && routedTax.failedStage === 0,
    'routed tax vector did not complete all stages',
  );
  console.log(
    `Robinhood Handler security vectors passed (creation=${artifact.creationBytes}, runtime=${artifact.runtimeBytes})`,
  );
  console.log(
    `Deployment envelope: deployer=${EXPECTED_OWNER}, estimatedGas=${deploymentEnvelope.estimatedGas}, `
      + `gasLimit=${deploymentEnvelope.gasLimit}, maxFeePerGas=${formatGwei(deploymentEnvelope.maxFeePerGas)} gwei, `
      + `maxPriorityFeePerGas=${formatGwei(deploymentEnvelope.maxPriorityFeePerGas)} gwei, `
      + `maxCost=${formatEther(deploymentEnvelope.maxCostWei)} ETH`,
  );
  console.log(
    `Deployment=${deployment.deployed ? 'verified' : 'not-recorded'}, `
      + `funding=${deployment.funded
        ? `verified:${deployment.fundingKind}`
        : deployment.unrecordedBalance ? 'unrecorded-balance' : 'pending'}, `
      + `balance=${formatEther(deployment.balance)} ETH, `
      + `live-tax=${routedTax.usedStateOverride ? 'state-override' : 'funded-handler'}, `
      + `live-v4-tax=${v4Tax.usedStateOverride ? 'state-override' : 'funded-handler'}`,
  );
  console.log(`Pre-owner runtime hash: ${artifact.runtimeHashBeforeOwnerPatch}`);
  console.log(`Creation hash: ${artifact.creationHash}`);
  console.log(`Expected-owner runtime hash: ${artifact.runtimeHashForExpectedOwner}`);
  console.log('No deployment, signing, funding, or transaction broadcast performed.');
}

try {
  await main();
} catch (error) {
  console.error(`Robinhood Handler validation failed: ${sanitizeError(error)}`);
  process.exitCode = 1;
}
