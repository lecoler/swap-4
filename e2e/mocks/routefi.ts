import type { Page } from '@playwright/test';
import { decodeFunctionData, encodeAbiParameters, encodeFunctionResult } from 'viem';
import { MULTICALL3_ADDRESS, ZERO_ADDRESS } from '../../src/config/chains';
import { ERC20_ABI, QUOTE_ENGINE_ABI } from '../../src/routefi/onchain/abi';
import { getRouteFiOnchainConfig } from '../../src/routefi/onchain/config';
import type { QuoteParams, RouteFiOnchainQuoteResult, RouteFiOnchainRoute } from '../../src/routefi/onchain/types';

interface MockRouteFiOptions {
  previewDelayMs?: number;
  finalDelayMs?: number;
}

interface JsonRpcRequest {
  id?: number | string;
  method?: string;
  params?: unknown[];
}

const bscConfig = getRouteFiOnchainConfig(56);
if (!bscConfig.enabled) throw new Error('BSC RouteFi Onchain mock requires enabled config');

const BSC_RPC_URL = 'https://bsc-dataseed.binance.org/**';
const USDT = bscConfig.tokens.USDT.address.toLowerCase();
const QUOTE_ENGINE = bscConfig.contracts.quoteEngine.toLowerCase();
const EMPTY_BYTES32 = `0x${'0'.repeat(64)}` as const;
const ROUTE_HASH = `0x${'ab'.repeat(32)}` as const;
const MOCK_BALANCE = 1_000_000_000_000_000_000_000n;
const MAX_ALLOWANCE = (1n << 256n) - 1n;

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

function routeForParams(params: QuoteParams): RouteFiOnchainRoute {
  return {
    legs: [
      {
        protocolType: 0,
        venueKey: EMPTY_BYTES32,
        adapter: '0x3333333333333333333333333333333333333333',
        tokenIn: params.tokenIn,
        tokenOut: params.tokenOut,
        pool: '0x4444444444444444444444444444444444444444',
        fee: 2500,
        adapterData: '0x',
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

function encodeMulticallBalances(): `0x${string}` {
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

  if (to === QUOTE_ENGINE) {
    if (options.previewDelayMs) await delay(options.previewDelayMs);
    const decoded = decodeFunctionData({ abi: QUOTE_ENGINE_ABI, data });
    if (decoded.functionName === 'quoteBestExactInput' || decoded.functionName === 'quoteBestExactOutput') {
      const [params] = decoded.args as unknown as [QuoteParams, number];
      return encodeFunctionResult({
        abi: QUOTE_ENGINE_ABI,
        functionName: decoded.functionName,
        result: quoteForParams(params, decoded.functionName === 'quoteBestExactInput'),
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

  if (to === MULTICALL3_ADDRESS.toLowerCase()) return encodeMulticallBalances();

  // 其他 eth_call 多为余额或元数据兜底，返回 uint256 避免 E2E 依赖真实 RPC。
  return uint256Word(MOCK_BALANCE);
}

async function handleRpcRequest(request: JsonRpcRequest, options: MockRouteFiOptions) {
  let result: unknown = '0x1';
  if (request.method === 'eth_call') {
    result = await handleEthCall((request.params?.[0] as Record<string, unknown> | undefined) ?? {}, options);
  } else if (request.method === 'eth_getBalance') {
    result = `0x${MOCK_BALANCE.toString(16)}`;
  } else if (request.method === 'eth_chainId') {
    result = '0x38';
  } else if (request.method === 'eth_blockNumber') {
    result = '0x1';
  }

  return {
    jsonrpc: '2.0',
    id: request.id ?? 1,
    result,
  };
}

export async function mockRouteFi(page: Page, options: MockRouteFiOptions = {}) {
  await page.route(BSC_RPC_URL, async (route) => {
    const payload = route.request().postDataJSON() as JsonRpcRequest | JsonRpcRequest[];
    const requests = Array.isArray(payload) ? payload : [payload];
    const responses = [];
    for (const request of requests) {
      responses.push(await handleRpcRequest(request, options));
    }
    await route.fulfill({ json: Array.isArray(payload) ? responses : responses[0] });
  });
}
