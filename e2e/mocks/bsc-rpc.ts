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
import { cheeseQuoteAbi } from '../../src/ecosystems/evm/domains/quotes/internal/cheese-quote-abi';
import { cheeseTokenTaxAbi } from '../../src/ecosystems/evm/domains/quotes/internal/cheese-token-tax';

const MULTICALL3_ADDRESS = '0xca11bde05977b3631167028862be2a173976ca11';
const USDT_ADDRESS = '0x55d398326f99059ff775485246999027b3197955';
const WBNB_ADDRESS = '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c';
const BSC_RPC_URLS = getRpcHttpUrls(56);
const CHEESE_POOL_MANAGER = '0xd9cce715619fa9082d21375b6b37a3a0d99138f4';
const HANDLER_DETECT_SELECTOR = toFunctionSelector('detectTokenPoolTypes(address[])');
const HANDLER_PRICE_SELECTOR = toFunctionSelector('getTokenPricesV2((address,address),(uint8,address)[])');
const CHEESE_POOL_SELECTOR = toFunctionSelector('getBondingCurvePoolByToken(address)');
const CHEESE_BUY_QUOTE_SELECTOR = toFunctionSelector('quoteBuyBondingCurve(address,uint256)');
const CHEESE_SELL_QUOTE_SELECTOR = toFunctionSelector('quoteSellBondingCurve(address,uint256)');
const CHEESE_PROGRESS_SELECTOR = toFunctionSelector('bondingCurveProgressBps(address)');
const CHEESE_TARGET_SELECTOR = toFunctionSelector('bondingCurveGraduationQuote(address)');
const CHEESE_BUY_TAX_SELECTOR = toFunctionSelector('BUY_TAX_BPS()');
const CHEESE_SELL_TAX_SELECTOR = toFunctionSelector('SELL_TAX_BPS()');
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

interface MockBscRpcOptions {
  cheese?: MockBscCheeseState;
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
  if (cheese && callData.startsWith(HANDLER_DETECT_SELECTOR)) {
    const decoded = decodeFunctionData({ abi: handlerDetectAbi, data: callData as `0x${string}` });
    return encodeFunctionResult({
      abi: handlerDetectAbi,
      functionName: 'detectTokenPoolTypes',
      result: decoded.args[0].map((token) => token.toLowerCase() === cheese.token.toLowerCase() ? 4n : 0n),
    });
  }
  if (cheese && callData.startsWith(HANDLER_PRICE_SELECTOR)) {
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
        priceUsdMantissa: request.kind === 4 ? 6n : 600n,
        priceUsdExponent10: request.kind === 4 ? -3 : 0,
        quoteSpotDeviationBps: 0n,
      })),
    });
  }
  if (cheese && target === CHEESE_POOL_MANAGER && callData.startsWith(CHEESE_POOL_SELECTOR)) {
    return encodeFunctionResult({
      abi: cheeseInitAbi,
      functionName: 'getBondingCurvePoolByToken',
      result: cheesePoolResult(cheese),
    });
  }
  if (cheese && target === CHEESE_POOL_MANAGER && callData.startsWith(CHEESE_BUY_QUOTE_SELECTOR)) {
    const decoded = decodeFunctionData({ abi: cheeseQuoteAbi, data: callData as `0x${string}` });
    return encodeFunctionResult({
      abi: cheeseQuoteAbi,
      functionName: 'quoteBuyBondingCurve',
      result: decoded.args[1] * 100_000n,
    });
  }
  if (cheese && target === CHEESE_POOL_MANAGER && callData.startsWith(CHEESE_SELL_QUOTE_SELECTOR)) {
    const decoded = decodeFunctionData({ abi: cheeseQuoteAbi, data: callData as `0x${string}` });
    return encodeFunctionResult({
      abi: cheeseQuoteAbi,
      functionName: 'quoteSellBondingCurve',
      result: decoded.args[1] / 100_000n,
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
  if (callData.startsWith('0x4d2301cc')) return uint256(10_000_000_000_000_000_000n);
  if (callData.startsWith('0x06fdde03')) return encodeAbiParameters([{ type: 'string' }], [cheese && target === cheese.token.toLowerCase() ? 'Cheese Token' : 'Cysic Token']);
  if (callData.startsWith('0x95d89b41')) return encodeAbiParameters([{ type: 'string' }], [cheese && target === cheese.token.toLowerCase() ? 'CHEESE' : 'CYS']);
  if (callData.startsWith('0x313ce567')) return uint256(18n);
  if (callData.startsWith('0x70a08231')) {
    return target === USDT_ADDRESS || target === WBNB_ADDRESS || target === cheese?.token.toLowerCase()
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
    if (request.method === 'eth_getCode' && options.cheese) result = '0x6000';
    return { jsonrpc: '2.0', id: request.id, result };
  };

  const handleRoute: Parameters<Page['route']>[1] = async (route) => {
    const payload = route.request().postDataJSON();
    const requests = Array.isArray(payload) ? payload : [payload];
    const responses = requests.map(rpcResponse);

    await route.fulfill({ json: Array.isArray(payload) ? responses : responses[0] });
  };
  await page.route(
    (url) => BSC_RPC_URLS.some((baseUrl) => url.href === baseUrl || url.href.startsWith(`${baseUrl}/`)),
    handleRoute,
  );
}
