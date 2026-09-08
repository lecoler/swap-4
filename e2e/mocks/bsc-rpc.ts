import type { Page } from '@playwright/test';
import {
  decodeFunctionData,
  encodeAbiParameters,
  encodeFunctionResult,
  toFunctionSelector,
} from 'viem';
import { getRpcHttpUrls } from '../../src/ecosystems/evm/config/node';
import { handlerDetectAbi } from '../../src/ecosystems/evm/domains/handler/handler-detect-abi';
import { handlerLegacyScientificPriceAbi } from '../../src/ecosystems/evm/domains/handler/handler-legacy-scientific-price-abi';
import { cheeseInitAbi } from '../../src/ecosystems/evm/domains/quotes/internal/cheese-init-abi';
import { cheeseTokenTaxAbi } from '../../src/ecosystems/evm/domains/quotes/internal/cheese-token-tax';
import { flapInitAbi } from '../../src/ecosystems/evm/domains/quotes/internal/flap-init-abi';
import { fourMemeInitAbi } from '../../src/ecosystems/evm/domains/quotes/internal/fourmeme-init-abi';
import { openFourInitAbi } from '../../src/ecosystems/evm/domains/quotes/internal/openfour-init-abi';
import { BSC_POOL_CLASSIFIER_V1_ABI } from '../../src/ecosystems/evm/domains/unified/chains/bsc/helper-abi';
import { BSC_UNIFIED_V7_PROFILE } from '../../src/ecosystems/evm/domains/unified/chains/bsc/profile';
import { UNIFIED_SINGLE_PLAN_V7_EXECUTOR_ABI } from '../../src/ecosystems/evm/domains/unified/versions/single-plan-v7/abi';
import type { UnifiedExecutionPlan } from '../../src/ecosystems/evm/domains/unified/core/types';
import { encodeMockUnifiedV7PriceLensResult, encodeMockUnifiedV7QuoteResult } from './routefi';

const MULTICALL3_ADDRESS = '0xca11bde05977b3631167028862be2a173976ca11';
const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
const USDT_ADDRESS = '0x55d398326f99059ff775485246999027b3197955';
const WBNB_ADDRESS = '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c';
const BSC_RPC_URLS = getRpcHttpUrls(56);
const CHEESE_POOL_MANAGER = '0xd9cce715619fa9082d21375b6b37a3a0d99138f4';
const HANDLER_DETECT_SELECTOR = toFunctionSelector('detectTokenPoolTypes(address[])');
const HANDLER_PRICE_SELECTOR = toFunctionSelector('getTokenPricesV2((address,address),(uint8,address)[])');
const CHEESE_POOL_SELECTOR = toFunctionSelector('getBondingCurvePoolByToken(address)');
const CHEESE_PROGRESS_SELECTOR = toFunctionSelector('bondingCurveProgressBps(address)');
const CHEESE_TARGET_SELECTOR = toFunctionSelector('bondingCurveGraduationQuote(address)');
const CHEESE_BUY_TAX_SELECTOR = toFunctionSelector('BUY_TAX_BPS()');
const CHEESE_SELL_TAX_SELECTOR = toFunctionSelector('SELL_TAX_BPS()');
const FOURMEME_TOKEN_MANAGER = '0x5c952063c7fc8610ffdb798152d69f0b9550762b';
const FOURMEME_TOKEN_INFO_SELECTOR = toFunctionSelector('_tokenInfos(address)');
const FLAP_PORTAL = '0xe2ce6ab80874fa9fa2aae65d277dd6b8e65c9de0';
const FLAP_TOKEN_INFO_SELECTOR = toFunctionSelector('getTokenV8Safe(address)');
const ERC20_ALLOWANCE_SELECTOR = toFunctionSelector('allowance(address,address)');
const POOL_CLASSIFIER_SELECTOR = toFunctionSelector(BSC_POOL_CLASSIFIER_V1_ABI[0]);
const POOL_CLASSIFIER = BSC_UNIFIED_V7_PROFILE.helpers.poolClassifier.toLowerCase();
const UNIFIED_QUOTE_FACADE = BSC_UNIFIED_V7_PROFILE.quoteFacade.toLowerCase();
const UNIFIED_TOKEN_PRICE_LENS = BSC_UNIFIED_V7_PROFILE.helpers.tokenPriceLens.toLowerCase();
const ERC20_ALLOWANCE_ABI = [{
  type: 'function',
  name: 'allowance',
  stateMutability: 'view',
  inputs: [{ name: 'owner', type: 'address' }, { name: 'spender', type: 'address' }],
  outputs: [{ name: '', type: 'uint256' }],
}] as const;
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

export function uint256(value: bigint): `0x${string}` {
  return `0x${value.toString(16).padStart(64, '0')}`;
}

export interface MockBscCheeseState {
  token: `0x${string}`;
  quoteToken?: `0x${string}`;
  state?: number;
  tokenType?: number;
  buyTaxBps?: bigint;
  sellTaxBps?: bigint;
}

export interface MockBscFourMemeState {
  token: `0x${string}`;
  raisedToken?: `0x${string}`;
  allowance?: bigint;
}

export interface MockBscFlapState {
  token: `0x${string}`;
  raisedToken?: `0x${string}`;
  nativeToQuoteSwapEnabled?: boolean;
  allowance?: bigint;
}

interface MockBscRpcOptions {
  beforeCall?: (call: { to: string; data: string }) => void | Promise<void>;
  simulatedOutputBps?: bigint;
  openFour?: MockBscFourMemeState & { transferable?: boolean };
  cheese?: MockBscCheeseState;
  fourMeme?: MockBscFourMemeState;
  flap?: MockBscFlapState;
  allowance?: bigint;
  expectedAllowanceSpender?: `0x${string}`;
}

function cheesePoolResult(state: MockBscCheeseState) {
  return {
    index: 7n,
    owner: '0x1111111111111111111111111111111111111111',
    token: state.token,
    quoteToken: state.quoteToken ?? '0x0000000000000000000000000000000000000000',
    fundManager: '0x2222222222222222222222222222222222222222',
    router: '0x3333333333333333333333333333333333333333',
    initialBase: 1_000_000n * 10n ** 18n,
    initialQuote: 1n * 10n ** 18n,
    totalSellingBase: 700_000n * 10n ** 18n,
    reserveBase: 800_000n * 10n ** 18n,
    reserveQuote: 6n * 10n ** 18n,
    state: state.state ?? 0,
    listedAt: 1_700_000_000n,
    tokenType: state.tokenType ?? 0,
    vault: '0x0000000000000000000000000000000000000000',
    vaultFactory: '0x0000000000000000000000000000000000000000',
    poolDetails: '{}',
  } as const;
}

function mockCallReturnData(
  target: string,
  callData: string,
  options: MockBscRpcOptions,
): `0x${string}` {
  const cheese = options.cheese;
  const fourMeme = options.fourMeme;
  const flap = options.flap;
  const openFour = options.openFour;
  const internalTokens = [cheese?.token, fourMeme?.token, flap?.token, openFour?.token]
    .filter((token): token is `0x${string}` => Boolean(token));
  if (target === UNIFIED_QUOTE_FACADE) {
    return encodeMockUnifiedV7QuoteResult(callData as `0x${string}`, { internalTokens });
  }
  if (target === BSC_UNIFIED_V7_PROFILE.executor.toLowerCase()) {
    const decoded = decodeFunctionData({ abi: UNIFIED_SINGLE_PLAN_V7_EXECUTOR_ABI, data: callData as `0x${string}` });
    if (decoded.functionName === 'swapExactInputV7') {
      return encodeFunctionResult({ abi: UNIFIED_SINGLE_PLAN_V7_EXECUTOR_ABI, functionName: 'swapExactInputV7',
        result: (decoded.args![1] as UnifiedExecutionPlan).expectedUserAmountOut * (options.simulatedOutputBps ?? 10_000n) / 10_000n });
    }
  }
  if (target === UNIFIED_TOKEN_PRICE_LENS) {
    return encodeMockUnifiedV7PriceLensResult(callData as `0x${string}`);
  }
  if (target === POOL_CLASSIFIER && callData.startsWith(POOL_CLASSIFIER_SELECTOR)) {
    const decoded = decodeFunctionData({
      abi: BSC_POOL_CLASSIFIER_V1_ABI,
      data: callData as `0x${string}`,
    });
    return encodeFunctionResult({
      abi: BSC_POOL_CLASSIFIER_V1_ABI,
      functionName: 'classifyTokens',
      result: decoded.args[0].map((token) => {
        const address = token.toLowerCase();
        const kind = cheese && address === cheese.token.toLowerCase()
          ? 4
          : fourMeme && address === fourMeme.token.toLowerCase()
            ? 1
            : openFour && address === openFour.token.toLowerCase()
              ? 2
            : flap && address === flap.token.toLowerCase()
              ? 3
              : 0;
        return {
          kind,
          quoteToken: kind === 4
            ? cheese?.quoteToken ?? ZERO_ADDRESS
            : kind === 1
              ? fourMeme?.raisedToken ?? USDT_ADDRESS
              : kind === 2
                ? openFour?.raisedToken ?? ZERO_ADDRESS
              : kind === 3
                ? flap?.raisedToken ?? USDT_ADDRESS
                : ZERO_ADDRESS,
          marketState: kind ? 1 : 0,
          diagnostics: 0n,
        };
      }),
    });
  }
  if (openFour && callData.startsWith(toFunctionSelector('tokens(address)'))) {
    return encodeFunctionResult({ abi: openFourInitAbi, functionName: 'tokens', result: [
      1, ZERO_ADDRESS, 1n, openFour.token, 'OpenFour Token', 'OPEN', 10n ** 27n, 8n * 10n ** 26n,
      10n ** 19n, openFour.raisedToken ?? ZERO_ADDRESS, ZERO_ADDRESS, ZERO_ADDRESS, ZERO_ADDRESS,
      ZERO_ADDRESS, ZERO_ADDRESS, ZERO_ADDRESS, 1n, true, false, false,
    ] });
  }
  if (openFour && target === openFour.token.toLowerCase()) {
    if (callData.startsWith(toFunctionSelector('buyFeeRate()'))) return uint256(300n);
    if (callData.startsWith(toFunctionSelector('sellFeeRate()'))) return uint256(500n);
  }
  if (openFour && callData.startsWith(toFunctionSelector('tokenPhase()'))) {
    return encodeFunctionResult({ abi: openFourInitAbi, functionName: 'tokenPhase', result: 0 });
  }
  if (openFour && target === openFour.token.toLowerCase() && callData.startsWith(toFunctionSelector('transfer(address,uint256)'))) {
    // OpenFour buy initialization probes a Vault transfer; zero means an explicitly blocked pool.
    return uint256(openFour.transferable === false ? 0n : 1n);
  }
  if (openFour && callData.startsWith(toFunctionSelector('getCurveLiquiditySnapshot(address)'))) {
    return encodeFunctionResult({ abi: openFourInitAbi, functionName: 'getCurveLiquiditySnapshot', result: {
      available: true, initialQuoteLiquidity: 10n ** 18n, initialTokenLiquidity: 10n ** 27n,
      currentQuoteLiquidity: 6n * 10n ** 18n, currentTokenLiquidity: 5n * 10n ** 26n,
      remainingForSale: 3n * 10n ** 26n, totalRaised: 5n * 10n ** 18n, lastPrice: 10n ** 14n,
    } });
  }
  if ((cheese || fourMeme || flap) && callData.startsWith(HANDLER_DETECT_SELECTOR)) {
    const decoded = decodeFunctionData({ abi: handlerDetectAbi, data: callData as `0x${string}` });
    return encodeFunctionResult({
      abi: handlerDetectAbi,
      functionName: 'detectTokenPoolTypes',
      result: decoded.args[0].map((token) => {
        if (cheese && token.toLowerCase() === cheese.token.toLowerCase()) return 4n;
        if (fourMeme && token.toLowerCase() === fourMeme.token.toLowerCase()) return 1n;
        if (flap && token.toLowerCase() === flap.token.toLowerCase()) return 3n;
        return 0n;
      }),
    });
  }
  if ((cheese || fourMeme || flap) && callData.startsWith(HANDLER_PRICE_SELECTOR)) {
    const decoded = decodeFunctionData({
      abi: handlerLegacyScientificPriceAbi,
      data: callData as `0x${string}`,
    });
    return encodeFunctionResult({
      abi: handlerLegacyScientificPriceAbi,
      functionName: 'getTokenPricesV2',
      result: decoded.args[1].map((request) => ({
        status: 1,
        source: request.kind === 4 ? 2 : 1,
        priceUsdMantissa: request.kind === 4 ? 6n : request.kind === 1 ? 1n : 600n,
        priceUsdExponent10: request.kind === 4 ? -3 : request.kind === 1 ? -4 : 0,
        quoteSpotDeviationBps: 0n,
      })),
    });
  }
  if (flap && target === FLAP_PORTAL && callData.startsWith(FLAP_TOKEN_INFO_SELECTOR)) {
    return encodeFunctionResult({
      abi: flapInitAbi,
      functionName: 'getTokenV8Safe',
      result: {
        status: 1,
        reserve: 5_000_000n * 10n ** 18n,
        circulatingSupply: 500_000_000n * 10n ** 18n,
        price: 10n ** 18n,
        tokenVersion: 0,
        r: 1n,
        h: 1n,
        k: 1n,
        dexSupplyThresh: 800_000_000n * 10n ** 18n,
        quoteTokenAddress: flap.raisedToken ?? USDT_ADDRESS,
        nativeToQuoteSwapEnabled: flap.nativeToQuoteSwapEnabled ?? true,
        extensionID: `0x${'0'.repeat(64)}`,
        buyTaxRate: 0n,
        sellTaxRate: 0n,
        pool: '0x0000000000000000000000000000000000000000',
        progress: 5n * 10n ** 17n,
        lpFeeProfile: 0,
        dexId: 0,
      },
    });
  }
  if (fourMeme && target === FOURMEME_TOKEN_MANAGER && callData.startsWith(FOURMEME_TOKEN_INFO_SELECTOR)) {
    return encodeFunctionResult({
      abi: fourMemeInitAbi,
      functionName: '_tokenInfos',
      result: [
        fourMeme.token,
        fourMeme.raisedToken ?? USDT_ADDRESS,
        1n,
        1_000_000_000n * 10n ** 18n,
        800_000_000n * 10n ** 18n,
        10_000_000n * 10n ** 18n,
        1_700_000_000n,
        500_000_000n * 10n ** 18n,
        5_000_000n * 10n ** 18n,
        10n ** 18n,
        1n,
        1n,
        0n,
      ],
    });
  }
  if (cheese && target === CHEESE_POOL_MANAGER && callData.startsWith(CHEESE_POOL_SELECTOR)) {
    return encodeFunctionResult({
      abi: cheeseInitAbi,
      functionName: 'getBondingCurvePoolByToken',
      result: cheesePoolResult(cheese),
    });
  }
  if (cheese && target === CHEESE_POOL_MANAGER && callData.startsWith(CHEESE_PROGRESS_SELECTOR)) {
    return encodeFunctionResult({ abi: cheeseInitAbi, functionName: 'bondingCurveProgressBps', result: 5_000n });
  }
  if (cheese && target === CHEESE_POOL_MANAGER && callData.startsWith(CHEESE_TARGET_SELECTOR)) {
    return encodeFunctionResult({
      abi: cheeseInitAbi,
      functionName: 'bondingCurveGraduationQuote',
      result: 10n * 10n ** 18n,
    });
  }
  if (cheese && target === cheese.token.toLowerCase() && callData.startsWith(CHEESE_BUY_TAX_SELECTOR)) {
    return encodeFunctionResult({
      abi: cheeseTokenTaxAbi,
      functionName: 'BUY_TAX_BPS',
      result: cheese.buyTaxBps ?? 0n,
    });
  }
  if (cheese && target === cheese.token.toLowerCase() && callData.startsWith(CHEESE_SELL_TAX_SELECTOR)) {
    return encodeFunctionResult({
      abi: cheeseTokenTaxAbi,
      functionName: 'SELL_TAX_BPS',
      result: cheese.sellTaxBps ?? 0n,
    });
  }
  if (callData.startsWith(ERC20_ALLOWANCE_SELECTOR) && options.allowance !== undefined) {
    const decoded = decodeFunctionData({
      abi: ERC20_ALLOWANCE_ABI,
      data: callData as `0x${string}`,
    });
    if (
      options.expectedAllowanceSpender
      && decoded.args[1].toLowerCase() !== options.expectedAllowanceSpender.toLowerCase()
    ) throw new Error(`Unexpected allowance spender ${decoded.args[1]}`);
    return uint256(options.allowance);
  }
  if (
    callData.startsWith(ERC20_ALLOWANCE_SELECTOR)
    && (target === fourMeme?.token.toLowerCase() || target === flap?.token.toLowerCase() || target === openFour?.token.toLowerCase())
  ) {
    return uint256(fourMeme?.allowance ?? flap?.allowance ?? openFour?.allowance ?? 0n);
  }
  if (callData.startsWith('0x4d2301cc')) return uint256(10_000_000_000_000_000_000n);
  if (callData.startsWith('0x06fdde03')) return encodeAbiParameters([{ type: 'string' }], [cheese && target === cheese.token.toLowerCase() ? 'Cheese Token' : 'Cysic Token']);
  if (callData.startsWith('0x95d89b41')) return encodeAbiParameters([{ type: 'string' }], [cheese && target === cheese.token.toLowerCase() ? 'CHEESE' : 'CYS']);
  if (callData.startsWith('0x313ce567')) return uint256(18n);
  if (callData.startsWith('0x70a08231')) {
    return target === USDT_ADDRESS
      || target === WBNB_ADDRESS
      || target === cheese?.token.toLowerCase()
      || target === fourMeme?.token.toLowerCase()
      || target === flap?.token.toLowerCase()
      || target === openFour?.token.toLowerCase()
      ? uint256(10_000_000_000_000_000_000n)
      : uint256(0n);
  }
  return uint256(0n);
}

function encodeMulticallResults(data: string, options: MockBscRpcOptions): `0x${string}` {
  const decoded = decodeFunctionData({ abi: MULTICALL3_AGGREGATE3_ABI, data: data as `0x${string}` });
  const [calls] = decoded.args;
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
      calls.map((call) => ({
        success: true,
        returnData: mockCallReturnData(call.target.toLowerCase(), call.callData.toLowerCase(), options),
      })),
    ],
  );
}

export async function mockBscRpc(page: Page, options: MockBscRpcOptions = {}) {
  const rpcResponse = (request: Record<string, unknown>) => {
    const params = Array.isArray(request.params) ? request.params : [];
    const call = params[0] as Record<string, unknown> | undefined;
    const data = String(call?.data ?? '').toLowerCase();
    const to = String(call?.to ?? '').toLowerCase();
    let result: string = '0x';

    if (request.method === 'eth_call' && to === MULTICALL3_ADDRESS) {
      result = encodeMulticallResults(data, options);
    } else if (request.method === 'eth_call') {
      result = mockCallReturnData(to, data, options);
    } else if (request.method === 'eth_getBalance') result = uint256(2_000_000_000_000_000_000n);
    else if (request.method === 'eth_estimateGas') result = '0x30d40';
    else if (request.method === 'eth_chainId') result = '0x38';
    else if (request.method === 'eth_blockNumber') result = '0x1';
    else if (request.method === 'eth_gasPrice') result = '0x3b9aca00';
    if (request.method === 'eth_getCode' && (options.cheese || options.fourMeme || options.flap || options.openFour)) result = '0x6000';
    return { jsonrpc: '2.0', id: request.id, result };
  };

  const handleRoute: Parameters<Page['route']>[1] = async (route) => {
    const payload = route.request().postDataJSON();
    const requests = Array.isArray(payload) ? payload : [payload];
    await Promise.all(requests.map(async (request) => {
      if (request.method === 'eth_call') await options.beforeCall?.(request.params[0]);
    }));
    const responses = requests.map(rpcResponse);

    await route.fulfill({ json: Array.isArray(payload) ? responses : responses[0] });
  };
  await page.route(
    (url) => BSC_RPC_URLS.some((baseUrl) => url.href === baseUrl || url.href.startsWith(`${baseUrl}/`)),
    handleRoute,
  );
}
