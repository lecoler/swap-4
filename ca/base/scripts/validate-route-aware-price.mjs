import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  createPublicClient,
  decodeFunctionResult,
  encodeFunctionData,
  getAddress,
  http,
  keccak256,
  parseAbi,
} from 'viem';
import { base } from 'viem/chains';

const ROOT = process.cwd();
const CONTRACT_FILE = path.join(
  ROOT,
  'ca',
  'base',
  'Handler.sol',
);
const RPC_CONFIG_FILE = path.join(
  ROOT,
  'src',
  'ecosystems',
  'evm',
  'config',
  'rpc-nodes.json',
);
const DEPLOYMENT_FILE = path.join(
  ROOT,
  'ca',
  'base',
  'deployments',
  'base-mainnet.json',
);
const REPORT_FILE = path.join(
  ROOT,
  '.tmp',
  'base-handler-route-aware-latest.json',
);

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
const ZERO_ROUTE_HASH = `0x${'0'.repeat(64)}`;
const TEST_HANDLER = '0x1000000000000000000000000000000000008453';
const EXPECTED_OWNER = '0xAD9ed10Fac1926001FEc9F84bf39625f671bd4d1';
const DEPLOYMENT_RECORD = JSON.parse(
  fs.readFileSync(DEPLOYMENT_FILE, 'utf8'),
);
const DEPLOYED_HANDLER = DEPLOYMENT_RECORD.handlerAddress
  ? getAddress(DEPLOYMENT_RECORD.handlerAddress)
  : null;
const VALIDATE_CANDIDATE = process.argv.includes('--candidate');
const HANDLER_UNDER_TEST = VALIDATE_CANDIDATE ? null : DEPLOYED_HANDLER;
const ONE_X18 = 10n ** 18n;
const Q96 = 2n ** 96n;
const PROBE_USD_X18 = 10n * ONE_X18;
const QUALITY_PROBE_USD = [1n, 10n, 100n, 1_000n, 10_000n];
const MAX_QUOTE_SPOT_DEVIATION_BPS = 1_000n;
const DEFAULT_SLIPPAGE_BPS = 100;
const MAX_COMMON_GAS = 50_000_000n;
const STATUS_OK = 1;
const STATUS_INVALID_REQUEST = 2;
const STATUS_INVALID_ROUTE = 3;
const STATUS_UNSUPPORTED_ROUTE = 4;
const STATUS_ORACLE_UNAVAILABLE = 5;
const STATUS_QUALITY_REJECTED = 7;
const STATUS_SEQUENCER_UNAVAILABLE = 8;

// Base official WETH predeploy; verified through the addresses skill and onchain reads.
const WETH = '0x4200000000000000000000000000000000000006';
// Chainlink ETH/USD feed on Base; verified through Chainlink deployment data and onchain reads.
const ETH_USD_ORACLE = '0x71041dddad3595F9CEd3DcCFBe3D1F4b0a16Bb70';
// Chainlink Base Sequencer Uptime Feed proxy; verified through official docs and onchain reads.
const BASE_SEQUENCER_UPTIME_FEED = '0xBCF85224fc0756B9Fa45aA7892530B47e10b6433';
// Current RouteFi deployment supplied and confirmed by the user; not re-verified by this migration.
const ROUTEFI_CONTRACTS = {
  quoteEngine: '0xfE9A402B9684f0B1899CCc47C9A064B2D09CefD1',
  swapExecutor: '0xF497cD44341ECeb9127d5B63cf0823e34A7724F0',
};

const SAMPLES = [
  {
    label: 'WAGMI',
    token: '0x2Ce1340F1d402aE75aFEb55003d7491645dB1857',
  },
  {
    label: 'RUSSELL',
    token: '0x0C5142BC58f9A61AB8C3D2085DD2F4e550c5cE0B',
  },
  {
    label: 'GURU',
    token: '0x41b481c3D2e3960F8f312212AdfeeCF6Ce7C35EF',
  },
  {
    label: 'BRIUN',
    token: '0x8c81B4c816d66D36c4bF348BdeC01dBCbC70E987',
  },
];

const GAS_CANDIDATES = [
  100_000n,
  150_000n,
  200_000n,
  300_000n,
  500_000n,
  750_000n,
  1_000_000n,
  2_000_000n,
  5_000_000n,
  10_000_000n,
  25_000_000n,
  MAX_COMMON_GAS,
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

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function delay(durationMs) {
  return new Promise((resolve) => setTimeout(resolve, durationMs));
}

async function withRpcRetry(task, attempts = 5) {
  let lastError;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await task();
    } catch (error) {
      lastError = error;
      if (attempt + 1 < attempts) await delay(500 * (attempt + 1));
    }
  }
  throw lastError;
}

function sameAddress(left, right) {
  return left.toLowerCase() === right.toLowerCase();
}

function assertChecksummed(label, address) {
  assert(getAddress(address) === address, `${label} is not EIP-55 checksummed: ${address}`);
}

function pow10(exponent) {
  let result = 1n;
  for (let index = 0; index < exponent; index += 1) result *= 10n;
  return result;
}

function mulDiv(a, b, denominator) {
  if (denominator === 0n) return 0n;
  return (a * b) / denominator;
}

function absDiffBps(a, b) {
  if (a === 0n && b === 0n) return 0n;
  const maximum = a > b ? a : b;
  const difference = a > b ? a - b : b - a;
  return mulDiv(difference, 10_000n, maximum);
}

function amountOutPerInX18(amountIn, amountOut, decimalsIn, decimalsOut) {
  if (decimalsIn >= decimalsOut) {
    return mulDiv(amountOut, ONE_X18 * pow10(decimalsIn - decimalsOut), amountIn);
  }
  return mulDiv(amountOut, ONE_X18, amountIn * pow10(decimalsOut - decimalsIn));
}

function sqrtPriceOutPerIn(sqrtPriceX96, decimals0, decimals1, tokenInIsToken0) {
  const ratioX96 = mulDiv(sqrtPriceX96, sqrtPriceX96, Q96);
  let forwardX18;
  if (decimals0 >= decimals1) {
    forwardX18 = mulDiv(ratioX96, ONE_X18 * pow10(decimals0 - decimals1), Q96);
  } else {
    forwardX18 = mulDiv(ratioX96, ONE_X18, Q96 * pow10(decimals1 - decimals0));
  }
  if (forwardX18 === 0n) return 0n;
  return tokenInIsToken0 ? forwardX18 : mulDiv(ONE_X18, ONE_X18, forwardX18);
}

function compileHandler() {
  const source = fs.readFileSync(CONTRACT_FILE, 'utf8');
  const sourcePath = 'ca/base/Handler.sol';
  const downSequencerPath = 'ca/base/test/DownSequencerFeed.sol';
  const input = {
    language: 'Solidity',
    sources: {
      [sourcePath]: { content: source },
      [downSequencerPath]: {
        content: `
          // SPDX-License-Identifier: MIT
          pragma solidity 0.8.34;
          contract DownSequencerFeed {
            function latestRoundData()
              external
              view
              returns (uint80, int256, uint256, uint256, uint80)
            {
              return (1, 1, block.timestamp - 7200, block.timestamp, 1);
            }
          }
          contract GracePeriodSequencerFeed {
            function latestRoundData()
              external
              view
              returns (uint80, int256, uint256, uint256, uint80)
            {
              return (1, 0, block.timestamp - 60, block.timestamp, 1);
            }
          }
          contract BoundaryEthUsdFeed {
            function decimals() external pure returns (uint8) {
              return 8;
            }
            function latestRoundData()
              external
              view
              returns (uint80, int256, uint256, uint256, uint80)
            {
              return (
                1,
                2000e8,
                block.timestamp - 1200,
                block.timestamp - 1200,
                1
              );
            }
          }
          contract StaleEthUsdFeed {
            function decimals() external pure returns (uint8) {
              return 8;
            }
            function latestRoundData()
              external
              view
              returns (uint80, int256, uint256, uint256, uint80)
            {
              return (
                1,
                2000e8,
                block.timestamp - 1201,
                block.timestamp - 1201,
                1
              );
            }
          }
          contract InvalidRoundEthUsdFeed {
            function decimals() external pure returns (uint8) {
              return 18;
            }
            function latestRoundData()
              external
              view
              returns (uint80, int256, uint256, uint256, uint80)
            {
              return (
                0,
                2000e18,
                block.timestamp - 1,
                block.timestamp - 2,
                0
              );
            }
          }
        `,
      },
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
    console.warn(line);
  }
  const compiled = parsed.contracts[sourcePath].Handler;
  assertChecksummed('expected owner', EXPECTED_OWNER);
  assert(
    compiled.abi.some(
      (entry) => entry.type === 'error' && entry.name === 'UnsupportedChain',
    ),
    'Handler ABI is missing the Base-only constructor guard',
  );
  const creation = `0x${compiled.evm.bytecode.object}`;
  const runtime = patchImmutableReferences(compiled, EXPECTED_OWNER);
  const creationBytes = (creation.length - 2) / 2;
  const runtimeBytes = (runtime.length - 2) / 2;
  assert(creationBytes > 0, 'Handler creation bytecode is empty');
  assert(runtimeBytes > 0, 'Handler runtime is empty');
  assert(runtimeBytes < 24_576, `Handler runtime exceeds EIP-170: ${runtimeBytes} bytes`);
  return {
    abi: compiled.abi,
    creationBytes,
    creationHash: keccak256(creation),
    runtime,
    runtimeBytes,
    runtimeHash: keccak256(runtime),
    expectedOwner: EXPECTED_OWNER,
    downSequencerRuntime:
      `0x${parsed.contracts[downSequencerPath].DownSequencerFeed.evm.deployedBytecode.object}`,
    gracePeriodSequencerRuntime:
      `0x${parsed.contracts[downSequencerPath].GracePeriodSequencerFeed.evm.deployedBytecode.object}`,
    boundaryOracleRuntime:
      `0x${parsed.contracts[downSequencerPath].BoundaryEthUsdFeed.evm.deployedBytecode.object}`,
    staleOracleRuntime:
      `0x${parsed.contracts[downSequencerPath].StaleEthUsdFeed.evm.deployedBytecode.object}`,
    invalidRoundOracleRuntime:
      `0x${parsed.contracts[downSequencerPath].InvalidRoundEthUsdFeed.evm.deployedBytecode.object}`,
    sourceSha256: createHash('sha256').update(source).digest('hex'),
  };
}

function patchImmutableReferences(compiled, addressValue) {
  const bytes = Buffer.from(compiled.evm.deployedBytecode.object, 'hex');
  const encodedAddress = Buffer.from(addressValue.slice(2).padStart(64, '0'), 'hex');
  const references = Object.values(
    compiled.evm.deployedBytecode.immutableReferences ?? {},
  ).flat();
  assert(references.length > 0, 'owner immutable reference missing from Handler runtime');
  for (const reference of references) {
    assert(reference.length === 32, `unexpected immutable reference length ${reference.length}`);
    encodedAddress.copy(bytes, reference.start);
  }
  return `0x${bytes.toString('hex')}`;
}

function loadBaseEndpoints() {
  const config = JSON.parse(fs.readFileSync(RPC_CONFIG_FILE, 'utf8'));
  const nodes = config.chains?.['8453']?.httpNodes ?? [];
  const requiredIds = ['h8453-base-rpc', 'h8453-mainnet', 'h8453-1500'];
  return requiredIds.map((id) => {
    const node = nodes.find((candidate) => candidate.id === id && !candidate.disabled);
    assert(node, `enabled Base RPC endpoint ${id} is missing`);
    return node;
  });
}

function createEndpointClient(endpoint) {
  return createPublicClient({
    chain: base,
    transport: http(endpoint.url, {
      batch: false,
      retryCount: 0,
      timeout: 30_000,
    }),
  });
}

async function readEthUsdX18(client) {
  const decimals = await withRpcRetry(() => client.readContract({
      address: ETH_USD_ORACLE,
      abi: oracleAbi,
      functionName: 'decimals',
    }));
  const round = await withRpcRetry(() => client.readContract({
      address: ETH_USD_ORACLE,
      abi: oracleAbi,
      functionName: 'latestRoundData',
    }));
  const [roundId, answer, , updatedAt, answeredInRound] = round;
  assert(answer > 0n, 'ETH/USD answer is not positive');
  assert(updatedAt > 0n && answeredInRound >= roundId, 'ETH/USD round metadata is invalid');
  return decimals <= 18
    ? answer * pow10(Number(18 - decimals))
    : answer / pow10(Number(decimals - 18));
}

async function readDecimals(client, token) {
  if (sameAddress(token, ZERO_ADDRESS)) return 18;
  return Number(await withRpcRetry(() => client.readContract({
    address: token,
    abi: erc20Abi,
    functionName: 'decimals',
  })));
}

async function discoverRequest(
  client,
  hashClient,
  sample,
  ethUsdX18,
  probeUsdX18 = PROBE_USD_X18,
) {
  const amountIn = mulDiv(probeUsdX18, ONE_X18, ethUsdX18);
  const params = {
    tokenIn: WETH,
    tokenOut: sample.token,
    amountIn,
    amountOut: 0n,
    feeMode: 0,
  };
  const data = encodeFunctionData({
    abi: quoteEngineAbi,
    functionName: 'quoteBestExactInput',
    args: [params, DEFAULT_SLIPPAGE_BPS],
  });
  const response = await withRpcRetry(() => client.call({
    to: ROUTEFI_CONTRACTS.quoteEngine,
    data,
    gas: 200_000_000n,
  }));
  assert(response.data && response.data !== '0x', `${sample.label} route discovery returned empty data`);
  const quote = decodeFunctionResult({
    abi: quoteEngineAbi,
    functionName: 'quoteBestExactInput',
    data: response.data,
  });
  assert(quote.ok, `${sample.label} route discovery returned not-ok`);
  assert(quote.amountOut > 0n, `${sample.label} route discovery returned zero amountOut`);
  assert(quote.route.legs.length > 0, `${sample.label} route discovery returned no legs`);

  const normalizedRoute = { ...quote.route, routeHash: ZERO_ROUTE_HASH };
  const calculatedHash = await withRpcRetry(() => hashClient.readContract({
    address: ROUTEFI_CONTRACTS.quoteEngine,
    abi: quoteEngineAbi,
    functionName: 'hashRoute',
    args: [normalizedRoute],
  }));
  assert(
    calculatedHash === quote.route.routeHash,
    `${sample.label} QuoteEngine route hash does not match`,
  );

  return {
    sample,
    quote,
    request: {
      token: sample.token,
      params,
      route: quote.route,
      quotedAmountOut: quote.amountOut,
    },
  };
}

async function discoverReverseRequest(client, hashClient, entry) {
  const params = {
    tokenIn: entry.sample.token,
    tokenOut: WETH,
    amountIn: entry.quote.amountOut,
    amountOut: 0n,
    feeMode: 1,
  };
  const data = encodeFunctionData({
    abi: quoteEngineAbi,
    functionName: 'quoteBestExactInput',
    args: [params, DEFAULT_SLIPPAGE_BPS],
  });
  const response = await withRpcRetry(() => client.call({
    to: ROUTEFI_CONTRACTS.quoteEngine,
    data,
    gas: 200_000_000n,
  }));
  assert(response.data && response.data !== '0x', `${entry.sample.label} reverse route returned empty data`);
  const quote = decodeFunctionResult({
    abi: quoteEngineAbi,
    functionName: 'quoteBestExactInput',
    data: response.data,
  });
  assert(quote.ok, `${entry.sample.label} reverse route returned not-ok`);
  assert(quote.amountOut > 0n, `${entry.sample.label} reverse route returned zero amountOut`);
  assert(quote.route.legs.length > 0, `${entry.sample.label} reverse route returned no legs`);
  const normalizedRoute = { ...quote.route, routeHash: ZERO_ROUTE_HASH };
  const calculatedHash = await withRpcRetry(() => hashClient.readContract({
    address: ROUTEFI_CONTRACTS.quoteEngine,
    abi: quoteEngineAbi,
    functionName: 'hashRoute',
    args: [normalizedRoute],
  }));
  assert(calculatedHash === quote.route.routeHash, `${entry.sample.label} reverse route hash does not match`);
  return {
    sample: { ...entry.sample, label: `${entry.sample.label}-reverse` },
    quote,
    request: {
      token: entry.sample.token,
      params,
      route: quote.route,
      quotedAmountOut: quote.amountOut,
    },
  };
}

async function spotForLeg(client, leg) {
  if (Number(leg.protocolType) === 0) {
    const token0 = await withRpcRetry(() =>
      client.readContract({ address: leg.pool, abi: v2Abi, functionName: 'token0' }));
    const token1 = await withRpcRetry(() =>
      client.readContract({ address: leg.pool, abi: v2Abi, functionName: 'token1' }));
    const reserves = await withRpcRetry(() =>
      client.readContract({ address: leg.pool, abi: v2Abi, functionName: 'getReserves' }));
    const forward = sameAddress(leg.tokenIn, token0) && sameAddress(leg.tokenOut, token1);
    const reverse = sameAddress(leg.tokenIn, token1) && sameAddress(leg.tokenOut, token0);
    assert(forward || reverse, 'V2 route tokens do not match pool');
    const reserveIn = forward ? reserves[0] : reserves[1];
    const reserveOut = forward ? reserves[1] : reserves[0];
    const decimalsIn = await readDecimals(client, leg.tokenIn);
    const decimalsOut = await readDecimals(client, leg.tokenOut);
    return amountOutPerInX18(reserveIn, reserveOut, decimalsIn, decimalsOut);
  }

  if (Number(leg.protocolType) === 1) {
    const token0 = await withRpcRetry(() =>
      client.readContract({ address: leg.pool, abi: v3Abi, functionName: 'token0' }));
    const token1 = await withRpcRetry(() =>
      client.readContract({ address: leg.pool, abi: v3Abi, functionName: 'token1' }));
    const slot0 = await withRpcRetry(() =>
      client.readContract({ address: leg.pool, abi: v3Abi, functionName: 'slot0' }));
    const liquidity = await withRpcRetry(() =>
      client.readContract({ address: leg.pool, abi: v3Abi, functionName: 'liquidity' }));
    assert(liquidity > 0n, 'V3 route pool has zero liquidity');
    const forward = sameAddress(leg.tokenIn, token0) && sameAddress(leg.tokenOut, token1);
    const reverse = sameAddress(leg.tokenIn, token1) && sameAddress(leg.tokenOut, token0);
    assert(forward || reverse, 'V3 route tokens do not match pool');
    const decimals0 = await readDecimals(client, token0);
    const decimals1 = await readDecimals(client, token1);
    return sqrtPriceOutPerIn(slot0[0], decimals0, decimals1, forward);
  }

  if (Number(leg.protocolType) === 5) {
    const wrap = sameAddress(leg.tokenIn, ZERO_ADDRESS) && sameAddress(leg.tokenOut, WETH);
    const unwrap = sameAddress(leg.tokenIn, WETH) && sameAddress(leg.tokenOut, ZERO_ADDRESS);
    assert(wrap || unwrap, 'invalid native bridge route');
    return ONE_X18;
  }

  throw new Error(`independent spot does not support protocolType=${leg.protocolType}`);
}

async function buildExpected(client, entries, ethUsdX18) {
  const expected = new Map();
  for (const entry of entries) {
    expected.set(
      entry.sample.token.toLowerCase(),
      await buildExpectedEntry(client, entry, ethUsdX18),
    );
  }
  return expected;
}

async function buildExpectedEntry(client, entry, ethUsdX18) {
  let routeSpotX18 = ONE_X18;
  for (const leg of entry.quote.route.legs) {
    routeSpotX18 = mulDiv(
      routeSpotX18,
      await spotForLeg(client, leg),
      ONE_X18,
    );
  }
  const tokenDecimals = await readDecimals(client, entry.sample.token);
  const anchorToToken = sameAddress(entry.request.params.tokenIn, WETH)
    && sameAddress(entry.request.params.tokenOut, entry.sample.token);
  const tokenToAnchor = sameAddress(entry.request.params.tokenIn, entry.sample.token)
    && sameAddress(entry.request.params.tokenOut, WETH);
  assert(anchorToToken || tokenToAnchor, `${entry.sample.label} is not WETH-anchored`);
  const quoteSpotX18 = amountOutPerInX18(
    entry.request.params.amountIn,
    entry.request.quotedAmountOut,
    anchorToToken ? 18 : tokenDecimals,
    anchorToToken ? tokenDecimals : 18,
  );
  return {
    priceUsdX18: anchorToToken
      ? mulDiv(ethUsdX18, ONE_X18, routeSpotX18)
      : mulDiv(ethUsdX18, routeSpotX18, ONE_X18),
    quoteSpotDeviationBps: absDiffBps(routeSpotX18, quoteSpotX18),
  };
}

async function callHandler(
  client,
  abi,
  runtime,
  requests,
  gas,
  additionalStateOverride = [],
) {
  const data = encodeFunctionData({
    abi,
    functionName: 'getTokenPricesWithRoutes',
    args: [ROUTEFI_CONTRACTS, requests],
  });
  const target = HANDLER_UNDER_TEST ?? TEST_HANDLER;
  const stateOverride = [
    ...(HANDLER_UNDER_TEST
      ? []
      : [{ address: TEST_HANDLER, code: runtime }]),
    ...additionalStateOverride,
  ];
  const response = await client.call({
    to: target,
    data,
    gas,
    ...(stateOverride.length > 0 ? { stateOverride } : {}),
  });
  assert(response.data && response.data !== '0x', 'Handler returned empty data');
  return decodeFunctionResult({
    abi,
    functionName: 'getTokenPricesWithRoutes',
    data: response.data,
  });
}

function resultsMatch(results, entries, expected) {
  if (results.length !== entries.length) return false;
  return results.every((result, index) => {
    const target = expected.get(entries[index].sample.token.toLowerCase());
    if (!target || Number(result.status) !== STATUS_OK || result.priceUsdX18 <= 0n) return false;
    const deviationDifference = result.quoteSpotDeviationBps > target.quoteSpotDeviationBps
      ? result.quoteSpotDeviationBps - target.quoteSpotDeviationBps
      : target.quoteSpotDeviationBps - result.quoteSpotDeviationBps;
    return absDiffBps(result.priceUsdX18, target.priceUsdX18) <= 10n
      && deviationDifference <= 10n;
  });
}

async function findPassingGas(client, abi, runtime, entries, expected) {
  const requests = entries.map((entry) => entry.request);
  let lastFailure = 'no-attempt';
  for (const gas of GAS_CANDIDATES) {
    try {
      const results = await callHandler(client, abi, runtime, requests, gas);
      if (resultsMatch(results, entries, expected)) return { gas, results };
      lastFailure = `status:${results.map((result) => Number(result.status)).join(',')}`;
    } catch {
      // Gas/transport failures are intentionally retried at the next explicit threshold.
      lastFailure = 'rpc-or-evm-error';
    }
    await delay(100);
  }
  return { failure: lastFailure };
}

async function verifyEndpoint(
  endpoint,
  compiled,
  entries,
  referenceClient,
) {
  const client = createEndpointClient(endpoint);
  const measureMinimumGas = endpoint.id === 'h8453-base-rpc';
  const portableGateGas = 500_000n;
  let stage = 'rpc-capability';
  try {
    const chainId = await withRpcRetry(() => client.getChainId());
    const blockNumber = await withRpcRetry(() => client.getBlockNumber());
    const quoteEngineCode = await withRpcRetry(() =>
      client.getBytecode({ address: ROUTEFI_CONTRACTS.quoteEngine }));
    const swapExecutorCode = await withRpcRetry(() =>
      client.getBytecode({ address: ROUTEFI_CONTRACTS.swapExecutor }));
    const oracleCode = await withRpcRetry(() =>
      client.getBytecode({ address: ETH_USD_ORACLE }));
    const sequencerCode = await withRpcRetry(() =>
      client.getBytecode({ address: BASE_SEQUENCER_UPTIME_FEED }));
    assert(chainId === 8453, `${endpoint.id} returned chainId=${chainId}`);
    assert(quoteEngineCode && quoteEngineCode !== '0x', `${endpoint.id} QuoteEngine code is empty`);
    assert(swapExecutorCode && swapExecutorCode !== '0x', `${endpoint.id} SwapExecutor code is empty`);
    assert(oracleCode && oracleCode !== '0x', `${endpoint.id} ETH/USD oracle code is empty`);
    assert(
      sequencerCode && sequencerCode !== '0x',
      `${endpoint.id} Base sequencer feed code is empty`,
    );
    // Each endpoint is checked against an independent spot snapshot taken
    // immediately before its calls. Low-liquidity pools can move while the
    // wider quality matrix runs, so sharing one old snapshot is flaky.
    const single = [];
    for (const entry of entries) {
      stage = `single-${entry.sample.label}`;
      const singleExpected = await buildExpected(
        referenceClient,
        [entry],
        await readEthUsdX18(referenceClient),
      );
      const passing = measureMinimumGas
        ? await findPassingGas(
          client,
          compiled.abi,
          compiled.runtime,
          [entry],
          singleExpected,
        )
        : {
            gas: portableGateGas,
            results: await withRpcRetry(() => callHandler(
              client,
              compiled.abi,
              compiled.runtime,
              [entry.request],
              portableGateGas,
            )),
          };
      if (!passing.gas || passing.gas > MAX_COMMON_GAS) {
        return {
          endpointId: endpoint.id,
          status: 'failed',
          stage,
          reason: passing.failure ?? 'gas-gate',
        };
      }
      assert(
        resultsMatch(passing.results, [entry], singleExpected),
        `${endpoint.id} ${entry.sample.label} math/status gate failed`,
      );
      single.push({
        label: entry.sample.label,
        passingGas: passing.gas.toString(),
        priceUsdX18: passing.results[0].priceUsdX18.toString(),
        quoteSpotDeviationBps: passing.results[0].quoteSpotDeviationBps.toString(),
      });
      await delay(300);
    }

    stage = 'batch';
    const batchExpected = await buildExpected(
      referenceClient,
      entries,
      await readEthUsdX18(referenceClient),
    );
    const batch = measureMinimumGas
      ? await findPassingGas(
        client,
        compiled.abi,
        compiled.runtime,
        entries,
        batchExpected,
      )
      : {
          gas: portableGateGas,
          results: await withRpcRetry(() => callHandler(
            client,
            compiled.abi,
            compiled.runtime,
            entries.map((entry) => entry.request),
            portableGateGas,
          )),
        };
    if (!batch.gas || batch.gas > MAX_COMMON_GAS) {
      return {
        endpointId: endpoint.id,
        status: 'failed',
        stage,
        reason: batch.failure ?? 'gas-gate',
      };
    }
    assert(
      resultsMatch(batch.results, entries, batchExpected),
      `${endpoint.id} batch math/status gate failed`,
    );

    return {
      endpointId: endpoint.id,
      status: 'passed',
      blockNumber: blockNumber.toString(),
      single,
      batchPassingGas: batch.gas.toString(),
      gasMeasurement: measureMinimumGas ? 'minimum-candidate' : 'portable-gate',
    };
  } catch {
    return {
      endpointId: endpoint.id,
      status: 'failed',
      stage,
      reason: 'rpc-or-capability-error',
    };
  }
}

function flipHash(hash) {
  const lastByte = Number.parseInt(hash.slice(-2), 16) ^ 1;
  return `${hash.slice(0, -2)}${lastByte.toString(16).padStart(2, '0')}`;
}

async function verifyNegativeVectors(client, compiled, entry, reverseEntry) {
  const unsupportedReverseFee = await callHandler(
    client,
    compiled.abi,
    compiled.runtime,
    [{
      ...reverseEntry.request,
      params: { ...reverseEntry.request.params, feeMode: 2 },
    }],
    5_000_000n,
  );
  assert(
    Number(unsupportedReverseFee[0].status) === STATUS_INVALID_REQUEST,
    'reverse FROM_OUTPUT_CONVERT request was not rejected',
  );
  assert(
    unsupportedReverseFee[0].priceUsdX18 === 0n,
    'reverse FROM_OUTPUT_CONVERT request returned a price',
  );

  const tamperedRequest = {
    ...entry.request,
    route: {
      ...entry.request.route,
      routeHash: flipHash(entry.request.route.routeHash),
    },
  };
  const tampered = await callHandler(
    client,
    compiled.abi,
    compiled.runtime,
    [tamperedRequest],
    5_000_000n,
  );
  assert(Number(tampered[0].status) === STATUS_INVALID_ROUTE, 'tampered route hash was not rejected');
  assert(tampered[0].priceUsdX18 === 0n, 'tampered route hash returned a price');

  const unsupportedLegs = entry.request.route.legs.map((leg, index) => (
    index === 0 ? { ...leg, protocolType: 4 } : leg
  ));
  const routeWithoutHash = {
    ...entry.request.route,
    legs: unsupportedLegs,
    routeHash: ZERO_ROUTE_HASH,
  };
  const unsupportedHash = await withRpcRetry(() => client.readContract({
    address: ROUTEFI_CONTRACTS.quoteEngine,
    abi: quoteEngineAbi,
    functionName: 'hashRoute',
    args: [routeWithoutHash],
  }));
  const unsupportedRequest = {
    ...entry.request,
    route: { ...routeWithoutHash, routeHash: unsupportedHash },
  };
  const unsupported = await callHandler(
    client,
    compiled.abi,
    compiled.runtime,
    [unsupportedRequest],
    5_000_000n,
  );
  assert(
    Number(unsupported[0].status) === STATUS_UNSUPPORTED_ROUTE,
    'unsupported protocol route did not return UNSUPPORTED_ROUTE',
  );
  assert(unsupported[0].priceUsdX18 === 0n, 'unsupported route returned a price');

  const distortedQuote = await callHandler(
    client,
    compiled.abi,
    compiled.runtime,
    [{
      ...entry.request,
      quotedAmountOut: entry.request.quotedAmountOut * 2n,
    }],
    5_000_000n,
  );
  assert(
    Number(distortedQuote[0].status) === STATUS_QUALITY_REJECTED,
    'distorted quote did not return QUALITY_REJECTED',
  );
  assert(
    distortedQuote[0].priceUsdX18 === 0n,
    'distorted quote returned a price',
  );

  const sequencerDown = await callHandler(
    client,
    compiled.abi,
    compiled.runtime,
    [entry.request],
    5_000_000n,
    [{
      address: BASE_SEQUENCER_UPTIME_FEED,
      code: compiled.downSequencerRuntime,
    }],
  );
  assert(
    Number(sequencerDown[0].status) === STATUS_SEQUENCER_UNAVAILABLE,
    'sequencer-down vector did not return SEQUENCER_UNAVAILABLE',
  );
  assert(
    sequencerDown[0].priceUsdX18 === 0n,
    'sequencer-down vector returned a price',
  );

  const sequencerGracePeriod = await callHandler(
    client,
    compiled.abi,
    compiled.runtime,
    [entry.request],
    5_000_000n,
    [{
      address: BASE_SEQUENCER_UPTIME_FEED,
      code: compiled.gracePeriodSequencerRuntime,
    }],
  );
  assert(
    Number(sequencerGracePeriod[0].status)
      === STATUS_SEQUENCER_UNAVAILABLE,
    'sequencer grace-period vector did not return SEQUENCER_UNAVAILABLE',
  );
  assert(
    sequencerGracePeriod[0].priceUsdX18 === 0n,
    'sequencer grace-period vector returned a price',
  );

  const boundaryOracle = await callHandler(
    client,
    compiled.abi,
    compiled.runtime,
    [entry.request],
    5_000_000n,
    [{
      address: ETH_USD_ORACLE,
      code: compiled.boundaryOracleRuntime,
    }],
  );
  assert(
    Number(boundaryOracle[0].status) === STATUS_OK
      && boundaryOracle[0].priceUsdX18 > 0n,
    'oracle heartbeat boundary was not accepted',
  );

  for (const [label, code] of [
    ['stale oracle', compiled.staleOracleRuntime],
    ['invalid oracle round', compiled.invalidRoundOracleRuntime],
  ]) {
    const result = await callHandler(
      client,
      compiled.abi,
      compiled.runtime,
      [entry.request],
      5_000_000n,
      [{ address: ETH_USD_ORACLE, code }],
    );
    assert(
      Number(result[0].status) === STATUS_ORACLE_UNAVAILABLE,
      `${label} did not return ORACLE_UNAVAILABLE`,
    );
    assert(result[0].priceUsdX18 === 0n, `${label} returned a price`);
  }
}

async function verifyQualitySampleMatrix(
  discoveryClient,
  hashClient,
  callClient,
  compiled,
  ethUsdX18,
) {
  const rows = [];
  for (const sample of SAMPLES) {
    let acceptedForToken = 0;
    for (const probeUsd of QUALITY_PROBE_USD) {
      let entry;
      try {
        entry = await discoverRequest(
          discoveryClient,
          hashClient,
          sample,
          ethUsdX18,
          probeUsd * ONE_X18,
        );
      } catch (error) {
        rows.push({
          label: sample.label,
          token: sample.token,
          probeUsd: probeUsd.toString(),
          status: 'quote-unavailable',
          reason: error instanceof Error
            ? error.message.replace(/https?:\/\/\S+/gi, '[redacted-url]')
            : 'unknown',
        });
        await delay(300);
        continue;
      }
      const expected = await buildExpectedEntry(
        callClient,
        entry,
        ethUsdX18,
      );
      const [result] = await callHandler(
        callClient,
        compiled.abi,
        compiled.runtime,
        [entry.request],
        5_000_000n,
      );
      const resultStatus = Number(result.status);
      const resultDeviation = result.quoteSpotDeviationBps;
      const shouldAccept =
        resultDeviation <= MAX_QUOTE_SPOT_DEVIATION_BPS;
      assert(
        resultStatus
          === (shouldAccept ? STATUS_OK : STATUS_QUALITY_REJECTED),
        `${sample.label} $${probeUsd} quality status mismatch`,
      );
      const deviationDelta =
        resultDeviation > expected.quoteSpotDeviationBps
          ? resultDeviation - expected.quoteSpotDeviationBps
          : expected.quoteSpotDeviationBps - resultDeviation;
      assert(
        deviationDelta <= 100n,
        `${sample.label} $${probeUsd} independent deviation drifted by ${deviationDelta}bps`,
      );
      assert(
        shouldAccept
          ? result.priceUsdX18 > 0n
          : result.priceUsdX18 === 0n,
        `${sample.label} $${probeUsd} quality price mismatch`,
      );
      if (shouldAccept) acceptedForToken += 1;
      rows.push({
        label: sample.label,
        token: sample.token,
        probeUsd: probeUsd.toString(),
        status: shouldAccept ? 'accepted' : 'quality-rejected',
        deviationBps: resultDeviation.toString(),
        route: routeSummary(entry),
      });
      await delay(300);
    }
    assert(
      acceptedForToken >= 2,
      `${sample.label} has fewer than two accepted quality samples`,
    );
  }
  const accepted = rows.filter((row) => row.status === 'accepted');
  const rejected = rows.filter((row) => row.status === 'quality-rejected');
  assert(
    accepted.length >= SAMPLES.length * 2,
    'quality matrix has insufficient accepted samples',
  );
  return {
    thresholdBps: MAX_QUOTE_SPOT_DEVIATION_BPS.toString(),
    acceptedCount: accepted.length,
    qualityRejectedCount: rejected.length,
    unavailableCount: rows.length - accepted.length - rejected.length,
    maximumAcceptedDeviationBps: accepted.reduce(
      (maximum, row) => {
        const value = BigInt(row.deviationBps);
        return value > maximum ? value : maximum;
      },
      0n,
    ).toString(),
    minimumRejectedDeviationBps: rejected.length
      ? rejected.reduce(
        (minimum, row) => {
          const value = BigInt(row.deviationBps);
          return value < minimum ? value : minimum;
        },
        BigInt(rejected[0].deviationBps),
      ).toString()
      : null,
    rows,
  };
}

function routeSummary(entry) {
  return entry.quote.route.legs.map((leg) => ({
    protocolType: Number(leg.protocolType),
    tokenIn: getAddress(leg.tokenIn),
    tokenOut: getAddress(leg.tokenOut),
    pool: getAddress(leg.pool),
    fee: Number(leg.fee),
    poolHops: Number(leg.poolHops),
  }));
}

function writeReport(report) {
  fs.mkdirSync(path.dirname(REPORT_FILE), { recursive: true });
  fs.writeFileSync(REPORT_FILE, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
}

async function verifyBrowserOrigin(endpoint, compiled, entries) {
  const requestedOrigin = process.env.BASE_HANDLER_TEST_ORIGIN;
  if (!requestedOrigin) return { status: 'skipped-origin-required' };
  const origin = new URL(requestedOrigin).origin;
  assert(origin === requestedOrigin, 'BASE_HANDLER_TEST_ORIGIN must be an exact origin');

  const data = encodeFunctionData({
    abi: compiled.abi,
    functionName: 'getTokenPricesWithRoutes',
    args: [ROUTEFI_CONTRACTS, entries.map((entry) => entry.request)],
  });
  const params = [
    {
      to: HANDLER_UNDER_TEST ?? TEST_HANDLER,
      data,
      gas: '0x7a120',
    },
    'latest',
  ];
  if (!HANDLER_UNDER_TEST) {
    params.push({
      [TEST_HANDLER]: {
        code: compiled.runtime,
      },
    });
  }
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.goto(`${origin}/`, {
      waitUntil: 'domcontentloaded',
      timeout: 30_000,
    });
    const response = await page.evaluate(async ({ url, rpcParams }) => {
      const rpcResponse = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'eth_call',
          params: rpcParams,
        }),
      });
      const payload = await rpcResponse.json();
      return {
        origin: location.origin,
        httpStatus: rpcResponse.status,
        rpcErrorCode: payload.error?.code,
        result: payload.result,
      };
    }, { url: endpoint.url, rpcParams: params });
    assert(response.origin === origin, 'browser probe origin mismatch');
    assert(response.httpStatus === 200, `browser probe HTTP ${response.httpStatus}`);
    assert(response.rpcErrorCode === undefined, `browser probe RPC error ${response.rpcErrorCode}`);
    assert(response.result, 'browser probe result is empty');
    const results = decodeFunctionResult({
      abi: compiled.abi,
      functionName: 'getTokenPricesWithRoutes',
      data: response.result,
    });
    assert(
      results.every(
        (result) =>
          Number(result.status) === STATUS_OK
          && result.priceUsdX18 > 0n
          && result.quoteSpotDeviationBps
            <= MAX_QUOTE_SPOT_DEVIATION_BPS,
      ),
      'browser origin status/quality gate failed',
    );
    return {
      status: 'passed',
      origin,
      httpStatus: response.httpStatus,
      statuses: results.map((result) => Number(result.status)),
      positivePrices: results.map((result) => result.priceUsdX18 > 0n),
      gas: '500000',
    };
  } finally {
    await browser.close();
  }
}

async function main() {
  assertChecksummed('WETH', WETH);
  assertChecksummed('ETH/USD oracle', ETH_USD_ORACLE);
  assertChecksummed('Base sequencer uptime feed', BASE_SEQUENCER_UPTIME_FEED);
  assertChecksummed('QuoteEngine', ROUTEFI_CONTRACTS.quoteEngine);
  assertChecksummed('SwapExecutor', ROUTEFI_CONTRACTS.swapExecutor);
  assert(
    DEPLOYMENT_RECORD.schemaVersion === 1
      && DEPLOYMENT_RECORD.chainId === 8453,
    'Base Handler deployment record has an unexpected schema or chainId',
  );
  if (!VALIDATE_CANDIDATE && DEPLOYED_HANDLER) {
    assertChecksummed('deployed Handler', DEPLOYED_HANDLER);
    assert(
      DEPLOYED_HANDLER === DEPLOYMENT_RECORD.handlerAddress,
      `deployment Handler must use exact EIP-55 checksum: ${DEPLOYED_HANDLER}`,
    );
  }
  for (const sample of SAMPLES) assertChecksummed(sample.label, sample.token);

  const compiled = compileHandler();
  const endpoints = loadBaseEndpoints();
  const officialEndpoint = endpoints.find((endpoint) => endpoint.id === 'h8453-mainnet');
  const publicNodeEndpoint = endpoints.find((endpoint) => endpoint.id === 'h8453-base-rpc');
  assert(officialEndpoint, 'Base official RPC endpoint is missing');
  assert(publicNodeEndpoint, 'Base PublicNode endpoint is missing');
  const officialClient = createEndpointClient(officialEndpoint);
  const publicNodeClient = createEndpointClient(publicNodeEndpoint);
  if (!VALIDATE_CANDIDATE && DEPLOYED_HANDLER) {
    const [deployedCode, deployedOwner] = await Promise.all([
      withRpcRetry(() =>
        publicNodeClient.getBytecode({ address: DEPLOYED_HANDLER })),
      withRpcRetry(() => publicNodeClient.readContract({
        address: DEPLOYED_HANDLER,
        abi: parseAbi(['function owner() view returns (address)']),
        functionName: 'owner',
      })),
    ]);
    assert(
      deployedCode && deployedCode !== '0x',
      'deployed Handler runtime is empty',
    );
    assert(
      keccak256(deployedCode) === compiled.runtimeHash,
      'deployed Handler runtime hash does not match the local candidate',
    );
    assert(
      deployedOwner === EXPECTED_OWNER,
      `deployed Handler owner mismatch: ${deployedOwner}`,
    );
  }
  const discoveryBlock = await withRpcRetry(() => officialClient.getBlockNumber());
  const ethUsdX18 = await readEthUsdX18(publicNodeClient);

  const entries = [];
  for (const sample of SAMPLES) {
    entries.push(await discoverRequest(officialClient, publicNodeClient, sample, ethUsdX18));
    await delay(500);
  }
  const expected = await buildExpected(publicNodeClient, entries, ethUsdX18);
  const reverseEntry = await discoverReverseRequest(
    officialClient,
    publicNodeClient,
    entries[0],
  );
  const reverseExpected = await buildExpected(
    publicNodeClient,
    [reverseEntry],
    ethUsdX18,
  );
  const reverseResults = await callHandler(
    publicNodeClient,
    compiled.abi,
    compiled.runtime,
    [reverseEntry.request],
    5_000_000n,
  );
  assert(
    resultsMatch(reverseResults, [reverseEntry], reverseExpected),
    'token-to-WETH reverse-direction price gate failed',
  );
  await verifyNegativeVectors(publicNodeClient, compiled, entries[0], reverseEntry);
  const qualitySamples = await verifyQualitySampleMatrix(
    officialClient,
    publicNodeClient,
    publicNodeClient,
    compiled,
    ethUsdX18,
  );

  const validationEndpoints = VALIDATE_CANDIDATE
    ? endpoints.filter((endpoint) =>
        endpoint.id === 'h8453-base-rpc' || endpoint.id === 'h8453-mainnet')
    : endpoints;
  const endpointResults = [];
  for (const endpoint of validationEndpoints) {
    let endpointResult;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      endpointResult = await verifyEndpoint(
        endpoint,
        compiled,
        entries,
        publicNodeClient,
      );
      if (endpointResult.status === 'passed') {
        break;
      }
      if (attempt < 2) await delay(1_000 * (attempt + 1));
    }
    endpointResults.push(endpointResult);
  }

  for (const endpoint of endpointResults) {
    if (endpoint.status === 'failed') {
      console.log(`${endpoint.endpointId}: failed stage=${endpoint.stage} reason=${endpoint.reason}`);
    }
  }
  const failed = endpointResults.filter((result) => result.status === 'failed');
  assert(failed.length === 0, `RPC gas gate failed: ${failed.map((entry) => entry.endpointId).join(', ')}`);
  const browserOrigin = VALIDATE_CANDIDATE
    ? { status: 'skipped', reason: 'candidate-state-override' }
    : await (async () => {
        const quickNodeEndpoint = endpoints.find((endpoint) => endpoint.id === 'h8453-1500');
        assert(quickNodeEndpoint, 'Base QuickNode endpoint is missing');
        return verifyBrowserOrigin(quickNodeEndpoint, compiled, entries);
      })();

  const report = {
    generatedAt: new Date().toISOString(),
    chainId: 8453,
    readOnly: true,
    transactionBroadcast: false,
    validationTarget: HANDLER_UNDER_TEST ?? 'state-override-candidate',
    discoveryBlock: discoveryBlock.toString(),
    compiler: {
      version: '0.8.34',
      optimizerRuns: 200,
      viaIR: true,
      appendCBOR: false,
    },
    sourceSha256: compiled.sourceSha256,
    expectedOwner: compiled.expectedOwner,
    creationBytes: compiled.creationBytes,
    creationHash: compiled.creationHash,
    runtimeBytes: compiled.runtimeBytes,
    runtimeHash: compiled.runtimeHash,
    ethUsdX18: ethUsdX18.toString(),
    reverseDirection: {
      status: 'passed',
      token: reverseEntry.sample.token,
      routeHash: reverseEntry.quote.route.routeHash,
      priceUsdX18: reverseResults[0].priceUsdX18.toString(),
      quoteSpotDeviationBps: reverseResults[0].quoteSpotDeviationBps.toString(),
    },
    qualitySamples,
    samples: entries.map((entry) => {
      const target = expected.get(entry.sample.token.toLowerCase());
      return {
        label: entry.sample.label,
        token: entry.sample.token,
        routeHash: entry.quote.route.routeHash,
        expectedPriceUsdX18: target.priceUsdX18.toString(),
        quoteSpotDeviationBps: target.quoteSpotDeviationBps.toString(),
        route: routeSummary(entry),
      };
    }),
    negativeVectors: {
      reverseOutputConvertFee: 'passed',
      tamperedRouteHash: 'passed',
      unsupportedProtocol: 'passed',
      qualityRejected: 'passed',
      sequencerDown: 'passed',
      sequencerGracePeriod: 'passed',
      oracleHeartbeatBoundary: 'passed',
      oracleStale: 'passed',
      oracleInvalidRound: 'passed',
    },
    endpoints: endpointResults,
    browserOrigin,
  };
  writeReport(report);

  console.log(
    `compile: creation=${compiled.creationBytes} bytes `
      + `hash=${compiled.creationHash}`,
  );
  console.log(
    `runtime: owner=${compiled.expectedOwner} bytes=${compiled.runtimeBytes} `
      + `hash=${compiled.runtimeHash}`,
  );
  console.log(`discovery: block=${discoveryBlock} samples=${entries.length}`);
  console.log(
    `quality: threshold=${qualitySamples.thresholdBps}bps `
      + `accepted=${qualitySamples.acceptedCount} `
      + `rejected=${qualitySamples.qualityRejectedCount} `
      + `unavailable=${qualitySamples.unavailableCount} `
      + `maxAccepted=${qualitySamples.maximumAcceptedDeviationBps}bps `
      + `minRejected=${qualitySamples.minimumRejectedDeviationBps ?? 'n/a'}bps`,
  );
  for (const entry of report.samples) {
    console.log(
      `${entry.label}: priceUsdX18=${entry.expectedPriceUsdX18} deviationBps=${entry.quoteSpotDeviationBps} legs=${entry.route.length}`,
    );
  }
  for (const endpoint of endpointResults) {
    if (endpoint.status !== 'passed') {
      console.log(`${endpoint.endpointId}: ${endpoint.status}`);
      continue;
    }
    console.log(
      `${endpoint.endpointId}: passed batchGas=${endpoint.batchPassingGas} singles=${endpoint.single.map((item) => `${item.label}:${item.passingGas}`).join(',')}`,
    );
  }
  console.log(`browser origin: ${browserOrigin.status}`);
  if (browserOrigin.status.startsWith('skipped')) {
    console.log('Set BASE_HANDLER_TEST_ORIGIN to validate QuickNode from the deployed browser origin.');
  }
  console.log(`report: ${path.relative(ROOT, REPORT_FILE)}`);
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : 'unknown validation error';
  const sanitized = message
    .replace(/https?:\/\/\S+/gi, '[redacted-url]')
    .replace(/0x[0-9a-fA-F]{128,}/g, '[redacted-calldata]');
  console.error(`Base route-aware price validation failed: ${sanitized}`);
  process.exit(1);
});
