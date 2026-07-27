import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import {
  createPublicClient,
  decodeFunctionResult,
  encodeFunctionData,
  getAddress,
  http,
} from 'viem';
import { bsc } from 'viem/chains';

import { compileAndValidateV2RoutingHandler } from './compile-v2-routing-handler.mjs';

const ROOT = process.cwd();
const HARNESS_SOURCE_PATH = 'ca/bsc/test/V2RoutingHandlerValidationHarness.sol';
const HANDLER_ADDRESS = getAddress(
  '0x5600000000000000000000000000000000000001',
);
const ROUTER_ADDRESS = getAddress(
  '0x5600000000000000000000000000000000000200',
);
const WRONG_ROUTER_ADDRESS = getAddress(
  '0x5600000000000000000000000000000000000201',
);
const MALFORMED_ROUTER_ADDRESS = getAddress(
  '0x5600000000000000000000000000000000000202',
);
const FORGED_ROUTER_ADDRESS = getAddress(
  '0x5600000000000000000000000000000000000204',
);
const EMPTY_ROUTER_ADDRESS = getAddress(
  '0x5600000000000000000000000000000000000203',
);
const BNB_USD_FEED = getAddress(
  '0x0567F2323251f0Aab15c8dFb1967E4e8A7D42aeE',
);
const WBNB = getAddress(
  '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c',
);
const TOKEN_IN = getAddress(
  '0x5600000000000000000000000000000000000070',
);
const TOKEN_OUT = getAddress(
  '0x5600000000000000000000000000000000000071',
);
const SMALL_OUTPUT = getAddress(
  '0x5600000000000000000000000000000000000050',
);
const MAX_INPUT = getAddress(
  '0x5600000000000000000000000000000000000060',
);
const BASE_EQUAL = getAddress(
  '0x5600000000000000000000000000000000000010',
);
const BASE_BETTER = getAddress(
  '0x5600000000000000000000000000000000000020',
);
const BASE_TIE_A = getAddress(
  '0x5600000000000000000000000000000000000030',
);
const BASE_TIE_B = getAddress(
  '0x5600000000000000000000000000000000000040',
);
const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function compileHarness() {
  const input = {
    language: 'Solidity',
    sources: {
      [HARNESS_SOURCE_PATH]: {
        content: fs.readFileSync(
          path.join(ROOT, HARNESS_SOURCE_PATH),
          'utf8',
        ),
      },
    },
    settings: {
      optimizer: { enabled: true, runs: 200 },
      viaIR: true,
      outputSelection: {
        '*': {
          '*': ['abi', 'evm.deployedBytecode.object'],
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
      maxBuffer: 32 * 1024 * 1024,
    },
  );
  const parsed = JSON.parse(output.slice(output.indexOf('{')));
  for (const entry of parsed.errors ?? []) {
    const message = entry.formattedMessage ?? entry.message;
    if (entry.severity === 'error') throw new Error(message);
    console.warn(message);
  }
  return parsed.contracts[HARNESS_SOURCE_PATH];
}

function runtime(contract) {
  return `0x${contract.evm.deployedBytecode.object}`;
}

function loadRpcUrls() {
  const config = JSON.parse(
    fs.readFileSync(
      path.join(ROOT, 'src/ecosystems/evm/config/rpc-nodes.json'),
      'utf8',
    ),
  );
  const nodes = config.chains?.[String(bsc.id)]?.httpNodes ?? [];
  return [
    ...(process.env.BSC_RPC_URL ? [process.env.BSC_RPC_URL] : []),
    ...nodes.filter((node) => !node.disabled).map((node) => node.url),
  ].filter((url, index, all) => all.indexOf(url) === index);
}

async function selectClient() {
  let lastError;
  for (const url of loadRpcUrls()) {
    const client = createPublicClient({
      chain: bsc,
      transport: http(url, {
        batch: false,
        retryCount: 0,
        timeout: 20_000,
      }),
    });
    try {
      assert(await client.getChainId() === bsc.id, 'wrong chainId');
      return { client, url };
    } catch (error) {
      lastError = error;
    }
  }
  throw new Error(`no BSC RPC available: ${lastError?.message}`);
}

const handler = compileAndValidateV2RoutingHandler();
const harness = compileHarness();
const { client, url } = await selectClient();
const blockNumber = await client.getBlockNumber();
const baseOverrides = [
  { address: HANDLER_ADDRESS, code: handler.deployedBytecode },
  {
    address: ROUTER_ADDRESS,
    code: runtime(harness.V2RoutingMockRouter),
  },
  {
    address: WRONG_ROUTER_ADDRESS,
    code: runtime(harness.V2RoutingWrongWrappedRouter),
  },
  {
    address: MALFORMED_ROUTER_ADDRESS,
    code: runtime(harness.V2RoutingMalformedRouter),
  },
  {
    address: FORGED_ROUTER_ADDRESS,
    code: runtime(harness.V2RoutingForgedRouter),
  },
];

async function call(functionName, args, additionalOverrides = []) {
  const data = encodeFunctionData({
    abi: handler.abi,
    functionName,
    args,
  });
  const response = await client.call({
    to: HANDLER_ADDRESS,
    data,
    blockNumber,
    stateOverride: [...baseOverrides, ...additionalOverrides],
  });
  return decodeFunctionResult({
    abi: handler.abi,
    functionName,
    data: response.data,
  });
}

function searchRequest(overrides = {}) {
  return {
    quoteKind: 0,
    router: ROUTER_ADDRESS,
    wrappedNative: WBNB,
    tokenIn: TOKEN_IN,
    tokenOut: TOKEN_OUT,
    amountSpecified: 10_000n,
    executionSlippageBps: 200,
    nativeIn: false,
    nativeOut: false,
    baseTokens: [],
    ...overrides,
  };
}

const checks = [];
function check(name, condition) {
  assert(condition, name);
  checks.push(name);
}

const invalid = await call('quoteBestV2Route', [
  searchRequest({ router: ZERO_ADDRESS }),
]);
check('zero Router returns INVALID_REQUEST', Number(invalid.status) === 3);
check(
  'INVALID_REQUEST clears swap and amounts',
  Number(invalid.swap.method) === 0
    && invalid.swap.router === ZERO_ADDRESS
    && invalid.amounts.length === 0,
);

const unsupported = await call('quoteBestV2Route', [
  searchRequest({ router: EMPTY_ROUTER_ADDRESS }),
]);
check(
  'empty Router runtime returns UNSUPPORTED_ROUTER',
  Number(unsupported.status) === 4,
);

const wrongWrapped = await call('quoteBestV2Route', [
  searchRequest({
    router: WRONG_ROUTER_ADDRESS,
    tokenIn: WBNB,
    nativeIn: true,
  }),
]);
check(
  'native request rejects Router WETH mismatch',
  Number(wrongWrapped.status) === 4,
);

const equalThreshold = await call('quoteBestV2Route', [
  searchRequest({ baseTokens: [BASE_EQUAL] }),
]);
check('50 BPS equality returns OK', Number(equalThreshold.status) === 1);
check(
  '50 BPS equality preserves the shorter path',
  equalThreshold.swap.path.length === 2,
);

const betterThreshold = await call('quoteBestV2Route', [
  searchRequest({ baseTokens: [BASE_BETTER] }),
]);
check(
  'strictly more than 50 BPS replaces the shorter path',
  betterThreshold.swap.path.length === 3
    && betterThreshold.swap.path[1] === BASE_BETTER,
);

const tie = await call('quoteBestV2Route', [
  searchRequest({ baseTokens: [BASE_TIE_B, BASE_TIE_A] }),
]);
check(
  'same-hop ties select lexicographically smaller path',
  tie.swap.path.length === 4
    && tie.swap.path[1] === BASE_TIE_A
    && tie.swap.path[2] === BASE_TIE_B,
);

const threeHop = await call('quoteBestV2Route', [
  searchRequest({ baseTokens: [BASE_TIE_B, BASE_TIE_A] }),
]);
check(
  'double-Base candidate selects a three-pool path',
  threeHop.swap.path.length === 4
    && threeHop.swap.path[1] === BASE_TIE_A
    && threeHop.swap.path[2] === BASE_TIE_B,
);
check(
  'candidate accounting covers direct, single and directed double Base',
  threeHop.candidateCount === 5n && threeHop.failedCandidateCount === 0n,
);

const exactOutputNative = await call('quoteBestV2Route', [
  searchRequest({
    quoteKind: 1,
    tokenIn: WBNB,
    amountSpecified: 10_000n,
    nativeIn: true,
    baseTokens: [BASE_TIE_A, BASE_TIE_B],
  }),
]);
check(
  'Exact Output Native-in method is NATIVE_FOR_EXACT_TOKENS',
  Number(exactOutputNative.swap.method) === 4,
);
check(
  'Exact Output Native-in value uses latest rounded-up amountInMax',
  exactOutputNative.swap.value === 8_160n
    && exactOutputNative.swap.amountInMax === 8_160n,
);

const nativeOut = await call('quoteBestV2Route', [
  searchRequest({ tokenOut: WBNB, nativeOut: true }),
]);
check(
  'Exact Input Native-out uses supporting-FOT method',
  Number(nativeOut.swap.method) === 2 && nativeOut.swap.value === 0n,
);
const ercInput = await call('quoteBestV2Route', [searchRequest()]);
check(
  'Exact Input ERC20-to-ERC20 uses supporting-FOT method',
  Number(ercInput.swap.method) === 3,
);
const exactOutputNativeOut = await call('quoteBestV2Route', [
  searchRequest({ quoteKind: 1, tokenOut: WBNB, nativeOut: true }),
]);
check(
  'Exact Output Native-out method mapping',
  Number(exactOutputNativeOut.swap.method) === 5,
);
const exactOutputErc = await call('quoteBestV2Route', [
  searchRequest({ quoteKind: 1 }),
]);
check(
  'Exact Output ERC20-to-ERC20 method mapping',
  Number(exactOutputErc.swap.method) === 6,
);

const refreshed = await call('quoteV2Path', [
  {
    quoteKind: 0,
    router: ROUTER_ADDRESS,
    amountSpecified: 20_000n,
    executionSlippageBps: 200,
    path: [TOKEN_IN, BASE_BETTER, TOKEN_OUT],
  },
]);
check(
  'fixed path refresh recomputes quote and protection',
  Number(refreshed.status) === 1
    && refreshed.quotedAmountOut === 20_102n
    && refreshed.amountOutMin === 19_699n,
);

const malformed = await call('quoteV2Path', [
  {
    quoteKind: 0,
    router: MALFORMED_ROUTER_ADDRESS,
    amountSpecified: 10_000n,
    executionSlippageBps: 200,
    path: [TOKEN_IN, TOKEN_OUT],
  },
]);
check(
  'malformed returndata is isolated as NO_LIQUIDITY',
  Number(malformed.status) === 2 && malformed.amounts.length === 0,
);

const forged = await call('quoteV2Path', [
  {
    quoteKind: 0,
    router: FORGED_ROUTER_ADDRESS,
    amountSpecified: 10_000n,
    executionSlippageBps: 200,
    path: [TOKEN_IN, TOKEN_OUT],
  },
]);
check(
  'exact-length forged dynamic-array returndata cannot revert decoding',
  Number(forged.status) === 2 && forged.amounts.length === 0,
);

const invalidPath = await call('quoteV2Path', [
  {
    quoteKind: 0,
    router: ROUTER_ADDRESS,
    amountSpecified: 10_000n,
    executionSlippageBps: 200,
    path: [TOKEN_IN, TOKEN_IN],
  },
]);
check('invalid fixed path is rejected', Number(invalidPath.status) === 3);

const amountTooSmall = await call('quoteBestV2Route', [
  searchRequest({
    tokenOut: SMALL_OUTPUT,
    amountSpecified: 1n,
    executionSlippageBps: 9_999,
  }),
]);
check(
  'zero rounded protection returns AMOUNT_TOO_SMALL',
  Number(amountTooSmall.status) === 5
    && amountTooSmall.swap.path.length === 0
    && amountTooSmall.amounts.length === 0,
);

const arithmeticError = await call('quoteBestV2Route', [
  searchRequest({
    quoteKind: 1,
    tokenOut: MAX_INPUT,
    amountSpecified: 1n,
  }),
]);
check(
  'overflowing Exact Output protection returns ARITHMETIC_ERROR',
  Number(arithmeticError.status) === 6
    && Number(arithmeticError.swap.method) === 0,
);

const emptyPrices = await call('getV2TokenUsdPrices', [[]]);
check('empty price batch performs a successful empty return', emptyPrices.length === 0);

const canonicalPrice = await call('getV2TokenUsdPrices', [
  [
    {
      router: ROUTER_ADDRESS,
      targetToken: { token: WBNB, decimals: 18 },
      baseTokens: [],
    },
  ],
]);
check(
  'canonical WBNB returns live Oracle price and one-token path',
  Number(canonicalPrice[0].status) === 1
    && canonicalPrice[0].priceUsdX18 > 0n
    && canonicalPrice[0].path.length === 1
    && canonicalPrice[0].path[0] === WBNB,
);

const invalidOracle = await call(
  'getV2TokenUsdPrices',
  [
    [
      {
        router: ROUTER_ADDRESS,
        targetToken: { token: WBNB, decimals: 18 },
        baseTokens: [],
      },
    ],
  ],
  [
    {
      address: BNB_USD_FEED,
      code: runtime(harness.V2RoutingInvalidOracle),
    },
  ],
);
check(
  'invalid Oracle data returns ORACLE_UNAVAILABLE',
  Number(invalidOracle[0].status) === 4
    && invalidOracle[0].path.length === 0,
);

const malformedOracle = await call(
  'getV2TokenUsdPrices',
  [
    [
      {
        router: ROUTER_ADDRESS,
        targetToken: { token: WBNB, decimals: 18 },
        baseTokens: [],
      },
    ],
  ],
  [
    {
      address: BNB_USD_FEED,
      code: runtime(harness.V2RoutingMalformedOracle),
    },
  ],
);
check(
  'malformed Oracle returndata returns ORACLE_UNAVAILABLE',
  Number(malformedOracle[0].status) === 4,
);

console.log(
  JSON.stringify(
    {
      chainId: bsc.id,
      rpcUrl: url,
      blockNumber: blockNumber.toString(),
      runtimeBytes: handler.runtimeBytes,
      externalMethods: Object.keys(handler.methodIdentifiers),
      checks,
    },
    null,
    2,
  ),
);
