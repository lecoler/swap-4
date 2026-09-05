import type { Page } from '@playwright/test';
import { decodeFunctionData, encodeAbiParameters, encodeFunctionResult, parseAbiParameters } from 'viem';
import { MULTICALL3_ADDRESS, ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import { loadEvmChainFeatureProfiles } from '../../src/ecosystems/evm/config/chain-feature-profiles';
import { getRpcHttpUrls, getRpcNodeConfig } from '../../src/ecosystems/evm/config/node';
import { handlerDetectAbi } from '../../src/ecosystems/evm/domains/handler/handler-detect-abi';
import { handlerLegacyScientificPriceAbi } from '../../src/ecosystems/evm/domains/handler/handler-legacy-scientific-price-abi';
import { getHandlerAddress } from '../../src/ecosystems/evm/domains/handler/handler-config';
import { ERC20_ABI, QUOTE_ENGINE_ABI } from '../../src/ecosystems/evm/domains/routefi/onchain/abi';
import { getRouteFiOnchainConfig } from '../../src/ecosystems/evm/domains/routefi/onchain/config';
import { routeFiVenueKey } from '../../src/ecosystems/evm/domains/routefi/onchain/protocol-label';
import { BSC_UNIFIED_V7_PROFILE } from '../../src/ecosystems/evm/domains/unified/chains/bsc/profile';
import { BSC_TOKEN_PRICE_LENS_V1_ABI } from '../../src/ecosystems/evm/domains/unified/chains/bsc/helper-abi';
import type {
  UnifiedExactInputRequest,
  UnifiedExactOutputPlan,
  UnifiedExactOutputRequest,
  UnifiedExecutionPlan,
} from '../../src/ecosystems/evm/domains/unified/core/types';
import { UNIFIED_SINGLE_PLAN_V7_QUOTE_FACADE_ABI } from '../../src/ecosystems/evm/domains/unified/versions/single-plan-v7/abi';
import { getCommonTokens } from '../../src/ecosystems/evm/domains/tokens/common-tokens';
import type {
  QuoteParams,
  RouteFiOnchainQuoteResult,
  RouteFiOnchainRoute,
} from '../../src/ecosystems/evm/domains/routefi/onchain/types';

interface MockRouteFiOptions {
  previewDelayMs?: number;
  finalDelayMs?: number;
  nativeBalance?: bigint;
  onRpcPayload?: (requests: readonly JsonRpcRequest[], isBatch: boolean) => void;
  onQuoteResponse?: () => void;
}

interface JsonRpcRequest {
  id?: number | string;
  method?: string;
  params?: unknown[];
}

await loadEvmChainFeatureProfiles(56, ['tokens', 'routeFi', 'handlerProfile']);

const routeFiBscConfig = getRouteFiOnchainConfig(56);
if (!routeFiBscConfig.enabled) throw new Error('BSC RouteFi Onchain mock requires enabled config');
const bscConfig = routeFiBscConfig;
const usdtToken = getCommonTokens(56).find((token) => token.symbol === 'USDT');
if (!usdtToken) throw new Error('BSC RouteFi Onchain mock requires USDT common token');
const USDT_ADDRESS = usdtToken.address;

const BSC_RPC_URLS = getRpcHttpUrls(56);
const BSC_WSS_URLS = (getRpcNodeConfig(56).wssNodes ?? [])
  .filter((node) => !node.disabled)
  .map((node) => node.url);
const USDT = USDT_ADDRESS.toLowerCase();
const QUOTE_ENGINE = bscConfig.contracts.quoteEngine.toLowerCase();
const UNIFIED_QUOTE_FACADE = BSC_UNIFIED_V7_PROFILE.quoteFacade.toLowerCase();
const UNIFIED_TOKEN_PRICE_LENS = BSC_UNIFIED_V7_PROFILE.helpers.tokenPriceLens.toLowerCase();
const HANDLER = getHandlerAddress(56)?.toLowerCase();
const EMPTY_BYTES32 = `0x${'0'.repeat(64)}` as const;
const ROUTE_HASH = `0x${'ab'.repeat(32)}` as const;
const MOCK_BALANCE = 1_000_000_000_000_000_000_000n;
const MAX_ALLOWANCE = (1n << 256n) - 1n;
const MOCK_POOL_ID = `0x${'12'.repeat(32)}` as const;
const MOCK_HOOKS = '0x7777777777777777777777777777777777777777';
const EMPTY_ROUTE: RouteFiOnchainRoute = {
  legs: [],
  poolHopCount: 0,
  routeHash: EMPTY_BYTES32,
};
const handlerMockAbi = [...handlerDetectAbi, ...handlerLegacyScientificPriceAbi] as const;

function nativeBalance(options: MockRouteFiOptions): bigint {
  return options.nativeBalance ?? MOCK_BALANCE;
}

const MULTICALL3_AGGREGATE3_ABI = [
  {
    type: 'function',
    name: 'aggregate3',
    stateMutability: 'payable',
    inputs: [
      {
        name: 'calls',
        type: 'tuple[]',
        components: [
          { name: 'target', type: 'address' },
          { name: 'allowFailure', type: 'bool' },
          { name: 'callData', type: 'bytes' },
        ],
      },
    ],
    outputs: [
      {
        name: 'returnData',
        type: 'tuple[]',
        components: [
          { name: 'success', type: 'bool' },
          { name: 'returnData', type: 'bytes' },
        ],
      },
    ],
  },
] as const;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function uint256Word(value: bigint): `0x${string}` {
  return `0x${value.toString(16).padStart(64, '0')}`;
}

function scaleAmount(amount: bigint, numerator: bigint, denominator: bigint): bigint {
  return (amount * numerator) / denominator;
}

function encodePancakeInfinityAdapterData(): `0x${string}` {
  return encodeAbiParameters(
    parseAbiParameters(
      '(bytes32 poolId, bytes32 venueKey, address poolManager, address currency0, address currency1, address hooks, uint24 fee, int24 tickSpacing, bytes32 parameters, bytes hookData, bytes32 hookDataHash, bool quoteEnabled, bool swapEnabled, uint8 hookStatus, bytes extraData) pool, bool zeroForOne',
    ),
    [
      {
        poolId: MOCK_POOL_ID,
        venueKey: routeFiVenueKey('PANCAKE_INFINITY'),
        poolManager: '0x6666666666666666666666666666666666666666',
        currency0: '0x0000000000000000000000000000000000000000',
        currency1: USDT_ADDRESS,
        hooks: MOCK_HOOKS,
        fee: 2500,
        tickSpacing: 50,
        parameters: EMPTY_BYTES32,
        hookData: '0x',
        hookDataHash: EMPTY_BYTES32,
        quoteEnabled: true,
        swapEnabled: true,
        hookStatus: 1,
        extraData: '0x',
      },
      true,
    ],
  );
}

function routeForParams(params: QuoteParams): RouteFiOnchainRoute {
  return {
    legs: [
      {
        protocolType: 2,
        venueKey: routeFiVenueKey('PANCAKE_INFINITY'),
        adapter: '0x3333333333333333333333333333333333333333',
        tokenIn: params.tokenIn,
        tokenOut: params.tokenOut,
        pool: ZERO_ADDRESS,
        fee: 2500,
        adapterData: encodePancakeInfinityAdapterData(),
        poolHops: 1,
      },
    ],
    poolHopCount: 1,
    routeHash: ROUTE_HASH,
  };
}

function quoteForParams(params: QuoteParams, exactInput: boolean): RouteFiOnchainQuoteResult {
  const amountIn = exactInput ? params.amountIn : scaleAmount(params.amountOut, 101n, 100n);
  const amountOut = exactInput ? scaleAmount(params.amountIn, 99n, 100n) : params.amountOut;

  return {
    ok: true,
    route: routeForParams(params),
    amountIn,
    amountOut,
    amountOutMin: exactInput ? scaleAmount(params.amountIn, 985n, 1000n) : 0n,
    requiredAmountIn: exactInput ? params.amountIn : 0n,
    maxAmountIn: exactInput ? 0n : scaleAmount(params.amountOut, 102n, 100n),
    feeAmount: 0n,
    feeToken: ZERO_ADDRESS,
    candidateCount: 1n,
    failedCandidateCount: 0n,
    reason: EMPTY_BYTES32,
  };
}

function normalizeUnifiedToken(address: `0x${string}`): `0x${string}` {
  return address.toLowerCase() === ZERO_ADDRESS
    ? BSC_UNIFIED_V7_PROFILE.wrappedNative
    : address;
}

function unifiedRouteForTokens(
  tokenIn: `0x${string}`,
  tokenOut: `0x${string}`,
): RouteFiOnchainRoute {
  return routeForParams({
    tokenIn: normalizeUnifiedToken(tokenIn),
    tokenOut: normalizeUnifiedToken(tokenOut),
    amountIn: 1n,
    amountOut: 0n,
    feeMode: 0,
  });
}

function unifiedAmountOut(
  request: UnifiedExactInputRequest,
  route: RouteFiOnchainRoute,
  internalTokens: ReadonlySet<string>,
): bigint {
  const internalLeg = route.legs.find((leg) => leg.protocolType === 7);
  if (!internalLeg) return scaleAmount(request.amountIn, 99n, 100n);
  return internalTokens.has(request.tokenOut.toLowerCase())
    ? request.amountIn * 100_000n
    : request.amountIn / 100_000n;
}

function unifiedExecutionPlan(
  request: UnifiedExactInputRequest,
  route: RouteFiOnchainRoute,
  amountOut?: bigint,
  internalTokens: ReadonlySet<string> = new Set(),
): UnifiedExecutionPlan {
  const expectedAmountOut = amountOut ?? unifiedAmountOut(request, route, internalTokens);
  return {
    mainRoute: route,
    feeRoute: EMPTY_ROUTE,
    feeAnchor: ZERO_ADDRESS,
    feeSettlement: ZERO_ADDRESS,
    sourceFeeAmount: 0n,
    expectedUserAmountOut: expectedAmountOut,
    userAmountOutMin: scaleAmount(expectedAmountOut, 995n, 1000n),
    expectedSettledFee: 0n,
    feeAmountOutMin: 0n,
    behaviorFlags: 0n,
    planHash: ROUTE_HASH,
  };
}

export function encodeMockUnifiedV7QuoteResult(
  data: `0x${string}`,
  options: { internalTokens?: readonly `0x${string}`[] } = {},
): `0x${string}` {
  const internalTokens = new Set((options.internalTokens ?? []).map((token) => token.toLowerCase()));
  const decoded = decodeFunctionData({ abi: UNIFIED_SINGLE_PLAN_V7_QUOTE_FACADE_ABI, data });
  const functionName = decoded.functionName;
  if (!functionName.startsWith('quote')) return '0x';
  const args = decoded.args as readonly unknown[];
  const exactOutput = functionName.includes('ExactOutput');
  if (exactOutput) {
    const request = args[0] as UnifiedExactOutputRequest;
    const supplied = args[1] as UnifiedExactOutputPlan | RouteFiOnchainRoute | undefined;
    const route = supplied && 'executionPlan' in supplied
      ? supplied.executionPlan.mainRoute
      : supplied && 'legs' in supplied
        ? supplied
        : unifiedRouteForTokens(request.tokenIn, request.tokenOut);
    const requiredAmountIn = scaleAmount(request.amountOut, 101n, 100n);
    const executionPlan = unifiedExecutionPlan({
      tokenIn: request.tokenIn,
      tokenOut: request.tokenOut,
      amountIn: requiredAmountIn,
      slippageBps: request.slippageBps,
    }, route, request.amountOut, internalTokens);
    const plan: UnifiedExactOutputPlan = {
      executionPlan,
      requiredAmountIn,
      maxAmountIn: scaleAmount(request.amountOut, 102n, 100n),
      planHash: ROUTE_HASH,
    };
    return encodeFunctionResult({
      abi: UNIFIED_SINGLE_PLAN_V7_QUOTE_FACADE_ABI,
      functionName,
      result: [true, plan, EMPTY_BYTES32],
    });
  }
  const request = args[0] as UnifiedExactInputRequest;
  const supplied = args[1] as UnifiedExecutionPlan | RouteFiOnchainRoute | undefined;
  const route = supplied && 'mainRoute' in supplied
    ? supplied.mainRoute
    : supplied && 'legs' in supplied
      ? supplied
      : unifiedRouteForTokens(request.tokenIn, request.tokenOut);
  return encodeFunctionResult({
    abi: UNIFIED_SINGLE_PLAN_V7_QUOTE_FACADE_ABI,
    functionName,
    result: [true, unifiedExecutionPlan(request, route, undefined, internalTokens), EMPTY_BYTES32],
  });
}

export function encodeMockUnifiedV7PriceLensResult(data: `0x${string}`): `0x${string}` {
  const decoded = decodeFunctionData({ abi: BSC_TOKEN_PRICE_LENS_V1_ABI, data });
  if (decoded.functionName !== 'getTokenPrices' && decoded.functionName !== 'getPairTokenPrices') return '0x';
  const [, requests] = decoded.args;
  const results = requests.map((request) => {
      return {
        status: 1,
        source: 1,
        // 通用交易 E2E 使用等价 USD 市价，避免 mock 的 1:1 报价被价格影响门禁拦截。
        priceUsdMantissa: 1n,
        priceUsdExponent10: 0,
        hasQuoteComparison: false,
        quoteSpotDeviationBps: 0n,
        routeOrigin: 0,
        hasDiscoveredPlan: false,
        priceRouteReusable: false,
        discoveredPlan: unifiedExecutionPlan({
          tokenIn: ZERO_ADDRESS,
          tokenOut: request.token,
          amountIn: 1n,
          slippageBps: 50,
        }, EMPTY_ROUTE, 1n),
      };
    });
  // Price loading can finish after the first quote; production then supplies the
  // current pair route. Both public PriceLens entry points must be represented.
  return decoded.functionName === 'getPairTokenPrices'
    ? encodeFunctionResult({
        abi: BSC_TOKEN_PRICE_LENS_V1_ABI,
        functionName: 'getPairTokenPrices',
        result: [results, { applied: false, anchorIndex: 0, pairRateX18: 0n }],
      })
    : encodeFunctionResult({
        abi: BSC_TOKEN_PRICE_LENS_V1_ABI,
        functionName: 'getTokenPrices',
        result: results,
      });
}

function encodeString(value: string): `0x${string}` {
  return encodeAbiParameters([{ type: 'string' }], [value]);
}

function encodeMulticallResults(data: `0x${string}`, options: MockRouteFiOptions): Promise<`0x${string}`> {
  const decoded = decodeFunctionData({ abi: MULTICALL3_AGGREGATE3_ABI, data });
  const [calls] = decoded.args;
  return Promise.all(
    calls.map(async (call) => {
      try {
        return {
          success: true,
          returnData: await handleEthCall(
            {
              to: call.target,
              data: call.callData,
            },
            options,
          ),
        };
      } catch (error) {
        if (call.allowFailure) return { success: false, returnData: '0x' as const };
        throw error;
      }
    }),
  ).then((results) =>
    encodeAbiParameters(
      [
        {
          type: 'tuple[]',
          components: [
            { name: 'success', type: 'bool' },
            { name: 'returnData', type: 'bytes' },
          ],
        },
      ],
      [results],
    ),
  );
}

function encodeHandlerPrices(data: `0x${string}`): `0x${string}` {
  const decoded = decodeFunctionData({ abi: handlerMockAbi, data });
  if (decoded.functionName === 'detectTokenPoolTypes') {
    const [tokens] = decoded.args;
    return encodeFunctionResult({
      abi: handlerDetectAbi,
      functionName: 'detectTokenPoolTypes',
      result: tokens.map(() => 0n),
    });
  }
  if (decoded.functionName === 'getTokenPricesV2') {
    const [, requests] = decoded.args;
    return encodeFunctionResult({
      abi: handlerLegacyScientificPriceAbi,
      functionName: 'getTokenPricesV2',
      result: requests.map(() => ({
        status: 1,
        source: 1,
        priceUsdMantissa: 1n,
        priceUsdExponent10: 0,
        quoteSpotDeviationBps: 0n,
      })),
    });
  }
  return '0x';
}

function encodeLegacyMulticallBalances(): `0x${string}` {
  return encodeAbiParameters(
    [
      {
        type: 'tuple[]',
        components: [
          { name: 'success', type: 'bool' },
          { name: 'returnData', type: 'bytes' },
        ],
      },
    ],
    [
      [
        { success: true, returnData: uint256Word(MOCK_BALANCE) },
        { success: true, returnData: uint256Word(MOCK_BALANCE) },
      ],
    ],
  );
}

async function handleEthCall(call: Record<string, unknown>, options: MockRouteFiOptions): Promise<`0x${string}`> {
  const to = String(call.to ?? '').toLowerCase();
  const data = String(call.data ?? '0x') as `0x${string}`;

  if (to === MULTICALL3_ADDRESS.toLowerCase()) {
    if (data.startsWith('0x82ad56cb')) return encodeMulticallResults(data, options);
    if (data.startsWith('0x4d2301cc')) return uint256Word(nativeBalance(options));
    return encodeLegacyMulticallBalances();
  }

  if (HANDLER && to === HANDLER) return encodeHandlerPrices(data);

  if (to === UNIFIED_QUOTE_FACADE) {
    if (options.previewDelayMs) await delay(options.previewDelayMs);
    options.onQuoteResponse?.();
    return encodeMockUnifiedV7QuoteResult(data);
  }

  if (to === UNIFIED_TOKEN_PRICE_LENS) {
    return encodeMockUnifiedV7PriceLensResult(data);
  }

  if (to === QUOTE_ENGINE) {
    if (options.previewDelayMs) await delay(options.previewDelayMs);
    const decoded = decodeFunctionData({ abi: QUOTE_ENGINE_ABI, data });
    if (decoded.functionName === 'quoteBestExactInput' || decoded.functionName === 'quoteBestExactOutput') {
      const [params] = decoded.args as unknown as [QuoteParams, number];
      options.onQuoteResponse?.();
      return encodeFunctionResult({
        abi: QUOTE_ENGINE_ABI,
        functionName: decoded.functionName,
        result: quoteForParams(params, decoded.functionName === 'quoteBestExactInput'),
      });
    }
    if (decoded.functionName === 'quoteRouteExactInput' || decoded.functionName === 'quoteRouteExactOutput') {
      const [params] = decoded.args as unknown as [QuoteParams, RouteFiOnchainRoute, number];
      options.onQuoteResponse?.();
      return encodeFunctionResult({
        abi: QUOTE_ENGINE_ABI,
        functionName: decoded.functionName,
        result: quoteForParams(params, decoded.functionName === 'quoteRouteExactInput'),
      });
    }
  }

  if (to === USDT) {
    const decoded = decodeFunctionData({ abi: ERC20_ABI, data });
    if (decoded.functionName === 'allowance') {
      if (options.finalDelayMs) await delay(options.finalDelayMs);
      return encodeFunctionResult({ abi: ERC20_ABI, functionName: 'allowance', result: MAX_ALLOWANCE });
    }
    if (decoded.functionName === 'balanceOf') {
      return encodeFunctionResult({ abi: ERC20_ABI, functionName: 'balanceOf', result: MOCK_BALANCE });
    }
    if (decoded.functionName === 'decimals') {
      return encodeFunctionResult({ abi: ERC20_ABI, functionName: 'decimals', result: 18 });
    }
    if (decoded.functionName === 'symbol') {
      return encodeFunctionResult({ abi: ERC20_ABI, functionName: 'symbol', result: 'USDT' });
    }
  }

  if (data.startsWith('0x06fdde03')) return encodeString(to === USDT ? 'Tether USD' : 'Cysic Token');
  if (data.startsWith('0x95d89b41')) return encodeString(to === USDT ? 'USDT' : 'CYS');
  if (data.startsWith('0x313ce567')) return uint256Word(18n);
  if (data.startsWith('0x70a08231')) return uint256Word(MOCK_BALANCE);

  // 其他 eth_call 多为余额或元数据兜底，返回 uint256 避免 E2E 依赖真实 RPC。
  return uint256Word(MOCK_BALANCE);
}

async function handleRpcRequest(request: JsonRpcRequest, options: MockRouteFiOptions) {
  let result: unknown = '0x1';
  if (request.method === 'eth_call') {
    result = await handleEthCall((request.params?.[0] as Record<string, unknown> | undefined) ?? {}, options);
  } else if (request.method === 'eth_getBalance') {
    result = `0x${nativeBalance(options).toString(16)}`;
  } else if (request.method === 'eth_estimateGas') {
    result = '0x30d40';
  } else if (request.method === 'eth_gasPrice') {
    result = '0x3b9aca00';
  } else if (request.method === 'eth_chainId') {
    result = '0x38';
  } else if (request.method === 'eth_blockNumber') {
    // 保持 E2E 节点高度一致且足够新，避免新鲜度排序引入真实链状态。
    result = '0x7fffffff';
  }

  return {
    jsonrpc: '2.0',
    id: request.id ?? 1,
    result,
  };
}

export async function mockRouteFi(page: Page, options: MockRouteFiOptions = {}) {
  const handleRoute: Parameters<Page['route']>[1] = async (route) => {
    const payload = route.request().postDataJSON() as JsonRpcRequest | JsonRpcRequest[];
    const requests = Array.isArray(payload) ? payload : [payload];
    options.onRpcPayload?.(requests, Array.isArray(payload));
    const responses = [];
    for (const request of requests) {
      responses.push(await handleRpcRequest(request, options));
    }
    await route.fulfill({ json: Array.isArray(payload) ? responses : responses[0] });
  };
  await page.route(
    (url) => BSC_RPC_URLS.some((baseUrl) => url.href === baseUrl || url.href.startsWith(`${baseUrl}/`)),
    handleRoute,
  );
  for (const url of BSC_WSS_URLS) {
    await page.routeWebSocket(url, (socket) => {
      socket.onMessage(async (message) => {
        const payload = JSON.parse(typeof message === 'string' ? message : message.toString()) as JsonRpcRequest | JsonRpcRequest[];
        const requests = Array.isArray(payload) ? payload : [payload];
        options.onRpcPayload?.(requests, Array.isArray(payload));
        const responses = [];
        for (const request of requests) responses.push(await handleRpcRequest(request, options));
        socket.send(JSON.stringify(Array.isArray(payload) ? responses : responses[0]));
      });
    });
  }
}
