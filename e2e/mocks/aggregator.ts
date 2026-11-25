import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { decodeFunctionData, encodeAbiParameters, encodeFunctionResult, getAddress, keccak256, parseAbi, toFunctionSelector, toHex, zeroAddress as ZERO, zeroHash, type Address, type Hex } from 'viem';
import { getRpcHttpUrls, getRpcNodeConfig } from '../../src/ecosystems/evm/config/node';
import { MULTICALL3_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import { BSC_AGGREGATOR_DEPLOYMENT as deployment, BSC_MARKET_DEPLOYMENT as markets } from '../../src/ecosystems/evm/domains/swap-aggregator/deployments/bsc';
import { createBscMarketConfig } from '../../src/ecosystems/evm/domains/swap-aggregator/config/bsc-markets';
import { POOL_CLASSIFIER_ABI } from '../../src/ecosystems/evm/domains/swap-aggregator/abi/PoolClassifier';
import { MARKET_LENS_ABI } from '../../src/ecosystems/evm/domains/swap-aggregator/abi/MarketLens';
import { TOKEN_PRICE_LENS_ABI } from '../../src/ecosystems/evm/domains/swap-aggregator/abi/TokenPriceLens';
import { FIXED_QUOTER_ABI } from '../../src/ecosystems/evm/domains/swap-aggregator/abi/FixedRouteQuoter';
import { TAX_SIMULATOR_ABI } from '../../src/ecosystems/evm/domains/swap-aggregator/abi/TaxSimulator';
import { EXECUTOR_ABI } from '../../src/ecosystems/evm/domains/swap-aggregator/abi/SwapExecutor';
import { ordinaryClassification } from '../../src/ecosystems/evm/domains/swap-aggregator/ordinary-classification';
import { marketAbi, ZERO_PARAMETERS } from '../../src/ecosystems/evm/domains/swap-aggregator/market-abi';
import { INFINITY_HOP, orderedTokens } from '../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import { encodeQuote } from '../../src/ecosystems/evm/domains/swap-aggregator/quote-wire';
import type { CandidateStreamRequest } from '../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import type { RouteQuote, ExecutionPlan } from '../../src/ecosystems/evm/domains/swap-aggregator/types';
import type { QuoteConfig } from '../../src/ecosystems/evm/domains/swap-aggregator/adapter-config';
import type { MarketSource } from '../../src/ecosystems/evm/domains/swap-aggregator/market-types';

export const quoteConfigFixture = (): QuoteConfig => JSON.parse(readFileSync(new URL('../../backend/candidate-service/adapter-addresses.json', import.meta.url), 'utf8'));

export { deployment as BSC_DEPLOYMENT };
const uint256 = (value: bigint): Hex => `0x${value.toString(16).padStart(64, '0')}`;
export interface MockMarket {
  brand: 'fourmeme' | 'openfour' | 'flap' | 'cheese' | 'genius-fun'; token: Address; quoteToken?: Address;
  source?: MarketSource;
  buyTaxBps?: bigint; sellTaxBps?: bigint; canBuy?: boolean; canSell?: boolean;
}
interface RpcRequest { id?: number | string; method: string; params?: unknown[] }
interface MockOptions {
  previewDelayMs?: number; nativeBalance?: bigint; market?: MockMarket;
  expectedAllowanceSpender?: Address;
  onRpcPayload?: (requests: readonly RpcRequest[], isBatch: boolean) => void;
  onQuoteResponse?: () => void;
  receiptStatus?: () => '0x1' | '0x0' | undefined;
  onQuoteRequest?: (request: CandidateStreamRequest) => void;
  beforeDetails?: () => Promise<void>;
  quoteAdapter?: () => Address;
}
const BALANCE = 1000n * 10n ** 18n, MAX = (1n << 256n) - 1n;
const USDT: Address = '0x55d398326f99059ff775485246999027b3197955';
const priceLens: Address = JSON.parse(readFileSync(new URL('../../src/ecosystems/evm/domains/swap-aggregator/deployments/metric-prices.json', import.meta.url), 'utf8'))['56'].address;
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const multicallAbi = parseAbi(['function aggregate3((address target,bool allowFailure,bytes callData)[] calls) payable returns ((bool success,bytes returnData)[])', 'function getEthBalance(address) view returns (uint256)']);
const erc20Abi = parseAbi(['function allowance(address,address) view returns (uint256)', 'function balanceOf(address) view returns (uint256)', 'function decimals() view returns (uint8)', 'function symbol() view returns (string)', 'function name() view returns (string)']);
const taxSelectors = new Set(TAX_SIMULATOR_ABI.filter(item => item.type === 'function').map(toFunctionSelector));

/** All quotes are deterministic fixtures, but use the real v3 wire and current helper ABIs. */
export async function mockAggregator(page: Page, options: MockOptions = {}) {
  await page.route('**/quote/config', route => route.fulfill({ json: quoteConfigFixture(), headers: { 'cache-control': 'no-store' } }));
  const market = options.market;
  const isInternal = (token: string) => Boolean(market && same(token, market.token));
  const classification = (token: Address) => {
    const c = ordinaryClassification(token);
    if (!market || !isInternal(token)) return { ...c, pool: { ...c.pool, parameters: ZERO_PARAMETERS } };
    const sourceIndex = { fourmeme: 0, openfour: 1, flap: 2, cheese: 3, 'genius-fun': 4 }[market.brand];
    const source = market.source ?? createBscMarketConfig(markets).sources[sourceIndex];
    return { ...c, readStatus: 1, validFields: 1023n, platformId: keccak256(toHex(market.brand)),
      launchStage: 1, executionProtocol: 4, quoteToken: market.quoteToken ?? ZERO,
      canBuy: market.canBuy ?? true, canSell: market.canSell ?? true, supportsRecipient: market.brand !== 'flap',
      pool: { ...c.pool, parameters: ZERO_PARAMETERS }, marketRef: { ...c.marketRef, chainId: 56n, token, source,
        sourceRevision: zeroHash, marketId: keccak256(toHex(token)), stage: 1, protocol: 4, market: source.registry } };
  };
  const amounts = (tokenIn: string, tokenOut: string, amount: bigint, eo: boolean) => {
    const numerator = isInternal(tokenOut) ? 100000n : isInternal(tokenIn) ? 1n : 99n;
    const denominator = isInternal(tokenIn) ? 100000n : isInternal(tokenOut) ? 1n : 100n;
    return eo ? { amountIn: (amount * denominator + numerator - 1n) / numerator, amountOut: amount }
      : { amountIn: amount, amountOut: amount * numerator / denominator };
  };
  function quote(plan: ExecutionPlan, tokenIn: Address, tokenOut: Address, amount: bigint, eo: boolean): RouteQuote {
    const a = amounts(tokenIn, tokenOut, amount, eo);
    return { ...a, feeAmount: 0n, feeToken: ZERO, plan: { feeNode: MAX, segments: plan.segments.map((s, i, all) => ({
      ...s, fundingAmount: i === 0 ? a.amountIn : 0n, amountInMax: a.amountIn,
      amountOut: i === all.length - 1 ? a.amountOut : a.amountIn,
    })) } };
  }
  function planFor(request: CandidateStreamRequest): ExecutionPlan {
    const segments: ExecutionPlan['segments'][number][] = [];
    const add = (a: Address, b: Address, adapter: Address, data: Hex) => segments.push({
      segment: { adapter: getAddress(adapter), params: { tokens: [getAddress(a), getAddress(b)], hopData: [data], recipient: getAddress(request.context.recipient), context: '0x' } },
      fundingAmount: 0n, amountInMax: 0n, amountOut: 0n,
    });
    if (request.first.enabled) add(request.first.tokenIn, request.first.tokenOut, request.first.adapter, request.first.data);
    const a = request.first.enabled ? request.first.tokenOut : request.tokenIn;
    const b = request.last.enabled ? request.last.tokenIn : request.tokenOut;
    if (!same(a, b)) {
      const [currency0, currency1] = orderedTokens(a, b);
      add(a, b, options.quoteAdapter?.() ?? deployment.contracts.InfinityCLAdapter!, encodeAbiParameters(INFINITY_HOP, [{
        key: { currency0, currency1, hooks: '0x7777777777777777777777777777777777777777',
          poolManager: '0xa0ffb9c1ce1fe56963b0321b32e7a0302114058b', fee: 2500, parameters: ZERO_PARAMETERS }, hookData: '0x',
      }]));
    }
    if (request.last.enabled) add(request.last.tokenIn, request.last.tokenOut, request.last.adapter, request.last.data);
    return { feeNode: MAX, segments };
  }
  await page.route('**/v3/quote', async route => {
    const request = route.request().postDataJSON() as CandidateStreamRequest;
    options.onQuoteRequest?.(request);
    if (options.previewDelayMs) await wait(options.previewDelayMs);
    const q = quote(planFor(request), request.tokenIn, request.tokenOut, BigInt(request.amount), request.exactOutput);
    const structure = { segments: q.plan.segments.map(s => ({ ...s, fundingAmount: 0n, amountInMax: 0n, amountOut: 0n })), feeNode: q.plan.feeNode };
    const routeId = keccak256(toHex(JSON.stringify(structure, (_key, value) => typeof value === 'bigint' ? value.toString() : value)));
    const envelope = { version: 1, requestId: request.requestId };
    await route.fulfill({ contentType: 'application/x-ndjson', body: [
      { ...envelope, sequence: 1, type: 'quote', routeId,
        quote: encodeQuote(q), quotedAt: Date.now(), expiresAt: Date.now() + 4000 },
      { ...envelope, sequence: 2, type: 'end', complete: true, sourcesComplete: true, evaluationComplete: true, hasQuote: true },
    ].map(event => JSON.stringify(event)).join('\n') + '\n' });
    options.onQuoteResponse?.();
  });
  async function ethCall(to: string, data: Hex): Promise<Hex> {
    if (same(to, MULTICALL3_ADDRESS)) {
      const d = decodeFunctionData({ abi: multicallAbi, data });
      if (d.functionName === 'getEthBalance') return uint256(options.nativeBalance ?? BALANCE);
      const results = await Promise.all(d.args[0].map(async c => {
        try { return { success: true, returnData: await ethCall(c.target, c.callData) }; }
        catch (error) { if (!c.allowFailure) throw error; return { success: false, returnData: '0x' as Hex }; }
      }));
      return encodeFunctionResult({ abi: multicallAbi, functionName: 'aggregate3', result: results });
    }
    if (same(to, markets.contracts.PoolClassifier)) {
      const abi = marketAbi(POOL_CLASSIFIER_ABI, true), d = decodeFunctionData({ abi, data });
      const [requests, sources] = d.args as [{ token: Address }[], MarketSource[]];
      if (market?.source && !sources.some(s => same(s.registry, market.source!.registry) && same(s.reader, market.source!.reader))) throw Error('Missing configured market source');
      return encodeFunctionResult({ abi, functionName: d.functionName, result: requests.map(r => classification(r.token)) });
    }
    if (same(to, markets.contracts.MarketLens)) {
      await options.beforeDetails?.();
      const abi = marketAbi(MARKET_LENS_ABI, true), d = decodeFunctionData({ abi, data });
      const [requests] = d.args as [{ token: Address }[]];
      return encodeFunctionResult({ abi, functionName: d.functionName, result: requests.map(r => ({
        classification: classification(r.token), raisedAmount: 5n * 10n ** 18n, targetRaisedAmount: 10n * 10n ** 18n,
        availableAmount: 300000000n * 10n ** 18n, availableToken: r.token, progressBps: 5000, progressBasis: zeroHash,
        buyTaxBps: market?.buyTaxBps ?? 0n, sellTaxBps: market?.sellTaxBps ?? 0n, transferTaxBps: 0n,
        protocolFeeBps: 0n, creatorFeeBps: 0n, accountQuota: 0n, capabilityRevision: zeroHash,
        quotePrice: { mantissa: 1n, exponent10: -5 },
      })) });
    }
    if (same(to, priceLens)) {
      const abi = marketAbi(TOKEN_PRICE_LENS_ABI, true), d = decodeFunctionData({ abi, data });
      const [requests] = d.args as [{ token: Address }[]];
      return encodeFunctionResult({ abi, functionName: d.functionName, result: requests.map(r => ({
        token: r.token, status: 1, quoteToken: USDT, quoteValid: true, usdValid: true,
        quotePrice: { mantissa: 1n, exponent10: isInternal(r.token) ? -5 : 0 },
        usdPrice: { mantissa: 1n, exponent10: isInternal(r.token) ? -5 : 0 }, poolIds: [], diagnostics: zeroHash,
      })) });
    }
    if (same(to, deployment.contracts.FixedRouteQuoter)) {
      const d = decodeFunctionData({ abi: FIXED_QUOTER_ABI, data });
      const [plan, amount] = d.args;
      const tokenIn = plan.segments[0].segment.params.tokens[0];
      const tokens = plan.segments[plan.segments.length - 1].segment.params.tokens;
      const tokenOut = tokens[tokens.length - 1];
      return encodeFunctionResult({ abi: FIXED_QUOTER_ABI, functionName: d.functionName,
        result: quote(plan, tokenIn, tokenOut, amount, d.functionName === 'requoteFixedExactOutput') });
    }
    if (same(to, deployment.contracts.SwapExecutor)) {
      const d = decodeFunctionData({ abi: EXECUTOR_ABI, data });
      if (d.functionName === 'swapExactInput' || d.functionName === 'swapExactOutput') {
        const r = d.args[0], a = amounts(r.tokenIn, r.tokenOut, r.amount, d.functionName === 'swapExactOutput');
        return encodeFunctionResult({ abi: EXECUTOR_ABI, functionName: d.functionName, result: {
          inputDebited: a.amountIn, inputRefundReceived: 0n, amountInSpent: a.amountIn,
          amountOutReceived: a.amountOut, feeToken: ZERO, feeReceived: 0n, refunds: [],
        } });
      }
    }
    // An unavailable optional tax probe is an execution revert, not an unhealthy RPC node.
    if (taxSelectors.has(data.slice(0, 10) as Hex)) throw Object.assign(new Error('execution reverted'), { code: 3 });
    const d = decodeFunctionData({ abi: erc20Abi, data });
    if (d.functionName === 'allowance') {
      if (options.expectedAllowanceSpender && !same(d.args[1], options.expectedAllowanceSpender)) throw Error('Unexpected approval spender');
      return uint256(MAX);
    }
    if (d.functionName === 'balanceOf') return uint256(BALANCE);
    if (d.functionName === 'decimals') return uint256(18n);
    return encodeFunctionResult({ abi: erc20Abi, functionName: d.functionName, result: same(to, USDT) ? 'USDT' : 'CYS' });
  }
  async function rpc(request: RpcRequest) {
    let result: unknown;
    try {
      switch (request.method) {
        case 'eth_call': { const c = request.params![0] as { to: string; data: Hex }; result = await ethCall(c.to, c.data); break; }
        case 'eth_getBalance': result = toHex(options.nativeBalance ?? BALANCE); break;
        case 'eth_estimateGas': result = '0x30d40'; break;
        case 'eth_gasPrice': result = '0x3b9aca00'; break;
        case 'eth_chainId': result = '0x38'; break;
        case 'eth_blockNumber': result = '0x7fffffff'; break;
        case 'eth_getTransactionReceipt': {
          const status = options.receiptStatus?.();
          result = status ? { status } : null;
          break;
        }
        default: throw Error('Unmocked RPC method');
      }
      return { jsonrpc: '2.0', id: request.id, result };
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 3) {
        return { jsonrpc: '2.0', id: request.id, error: { code: 3, message: error.message, data: '0x' } };
      }
      return { jsonrpc: '2.0', id: request.id, error: { code: -32601, message: `E2E unsupported call: ${request.method}` } };
    }
  }
  const handle = async (payload: RpcRequest | RpcRequest[]) => {
    const requests = Array.isArray(payload) ? payload : [payload];
    options.onRpcPayload?.(requests, Array.isArray(payload));
    const results = await Promise.all(requests.map(rpc));
    return Array.isArray(payload) ? results : results[0];
  };
  const urls = getRpcHttpUrls(56);
  await page.route(url => urls.some(base => url.href === base || url.href.startsWith(`${base}/`)), async route => {
    await route.fulfill({ json: await handle(route.request().postDataJSON()) });
  });
  for (const node of getRpcNodeConfig(56).wssNodes ?? []) if (!node.disabled) await page.routeWebSocket(node.url, socket => {
    socket.onMessage(async message => socket.send(JSON.stringify(await handle(JSON.parse(message.toString())))));
  });
}
