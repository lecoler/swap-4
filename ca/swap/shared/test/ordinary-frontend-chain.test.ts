import fs from 'node:fs/promises';
import { beforeAll, afterAll, expect, test, vi } from 'vitest';
import { encodeAbiParameters, parseAbiParameters, keccak256, toHex, decodeFunctionData, decodeErrorResult, encodeFunctionData, decodeFunctionResult, erc20Abi, padHex, type Address, type Hex } from 'viem';
import { AggregatorClient } from '../../../../src/ecosystems/evm/domains/swap-aggregator/client';
import { computeV4PoolId } from '../../../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import { fixtures } from './ordinary-fixtures';
import { verifyFrontendAbi } from '../generate-frontend.mjs';
import { AGGREGATOR_ABI_REVISION_PREFIX } from '../../../../src/ecosystems/evm/domains/swap-aggregator/abi/version';
import { USER, ZERO } from '../../robinhood/test/vm.mjs';
import { createAggregatorModeQuoteSource } from '../../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/quote-source';
import { createPoolSourceService } from '../../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/service';
import { PoolSourceEngine } from '../../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/engine';
import { SourceHttp } from '../../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/providers';
import { probeAggregatorPathTax } from '../../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/tax-simulation';
import { getTokenPrices } from '../../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/market-prices';
import { measureAggregatorTax } from '../../../../src/ecosystems/evm/domains/swap-aggregator/dynamic-tax';
import { aggregatorSwapTx, buildAggregatorFinalQuote } from '../../../../src/ecosystems/evm/domains/swap-aggregator/final-quote';
import { EXECUTOR_ABI } from '../../../../src/ecosystems/evm/domains/swap-aggregator/abi/SwapExecutor';
import { TAX_SIMULATOR_ABI } from '../../../../src/ecosystems/evm/domains/swap-aggregator/abi/TaxSimulator';
import { PATH_QUOTER_ABI } from '../../../../src/ecosystems/evm/domains/swap-aggregator/abi/PathQuoter';
import type { AggregatorDeployment, RawAggregatorQuote, RoutesResult } from '../../../../src/ecosystems/evm/domains/swap-aggregator/types';
import type { MarketDeployment } from '../../../../src/ecosystems/evm/domains/swap-aggregator/market-types';
import type { TaxSimulatorDeployment } from '../../../../src/ecosystems/evm/domains/swap-aggregator/tax-simulator-config';
import type { QuoteRequestContext } from '../../../../src/ecosystems/evm/domains/quotes/quote-source';

const chainId = Number(process.env.AGGREGATOR_TEST_CHAIN_ID ?? '8453');
const sample = fixtures[chainId as keyof typeof fixtures];
const { CHAIN, RPC, deploy: chainDeployment, sourceProfile, policy, positionManager } = sample;
const state = vi.hoisted(() => ({ deployment: undefined as AggregatorDeployment | undefined, market: undefined as MarketDeployment | undefined,
  tax: undefined as TaxSimulatorDeployment | undefined, rpc: undefined as unknown }));
vi.mock('../../../../src/ecosystems/evm/domains/swap-aggregator/deployments/base', () => ({
  get BASE_AGGREGATOR_DEPLOYMENT() { return state.deployment; },
  get BASE_MARKET_DEPLOYMENT() { return state.market; },
  get BASE_TAX_SIMULATOR_DEPLOYMENT() { return state.tax; },
}));
vi.mock('../../../../src/ecosystems/evm/domains/swap-aggregator/deployments/arbitrum', () => ({
  get ARBITRUM_AGGREGATOR_DEPLOYMENT() { return state.deployment; },
  get ARBITRUM_MARKET_DEPLOYMENT() { return state.market; },
  get ARBITRUM_TAX_SIMULATOR_DEPLOYMENT() { return state.tax; },
}));
vi.mock('../../../../src/ecosystems/evm/domains/swap-aggregator/deployments/xlayer', () => ({
  get XLAYER_AGGREGATOR_DEPLOYMENT() { return state.deployment; },
  get XLAYER_MARKET_DEPLOYMENT() { return state.market; },
  get XLAYER_TAX_SIMULATOR_DEPLOYMENT() { return state.tax; },
}));
vi.mock('../../../../src/ecosystems/evm/domains/swap-aggregator/chain-support', () => ({
  isAggregatorChain: (id: number) => id === Number(process.env.AGGREGATOR_TEST_CHAIN_ID ?? '8453') || id === 4663,
}));
vi.mock('../../../../src/ecosystems/evm/domains/rpc/public-read-client', () => ({
  createPublicReadClient: (chainId: number) => { expect(chainId).toBe(Number(process.env.AGGREGATOR_TEST_CHAIN_ID ?? '8453'));return state.rpc; },
}));

const enc = (type: string, values: readonly unknown[]) => encodeAbiParameters(parseAbiParameters(type), values);
const funding = CHAIN.weth as Address;
const stable = sample.stable;
const deployed = process.env.AGGREGATOR_TEST_DEPLOYED === '1';
const report: { chainId: number; deployed: boolean; block?: string; results: unknown[] } = { chainId, deployed, results: [] };
const records: { method: string; to?: string; selector?: string; ms: number }[] = [];
const taxDiagnostics: unknown[] = [];
let overrides: Record<string, unknown>, block: string;
let nextRpcAt = 0;
async function rpc(method: string, params: unknown[]) {
  if ('requestIntervalMs' in sample) {
    const delay = Math.max(0, nextRpcAt - Date.now());nextRpcAt = Math.max(nextRpcAt, Date.now()) + sample.requestIntervalMs;
    await new Promise((r) => setTimeout(r, delay));
  }
  const response = await fetch(RPC, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(60000) });
  const body = await response.json();if (body.error) throw Object.assign(new Error(body.error.message), { data: body.error.data });return body.result;
}
beforeAll(async () => {
  const fixture = deployed ? undefined : await chainDeployment();
  if (fixture) await verifyFrontendAbi(fixture.artifacts);
  block = await rpc('eth_blockNumber', []);report.block = block;
  expect(await rpc('eth_chainId', [])).toBe(toHex(chainId));
  if (deployed) {
    const maps = await vi.importActual<Record<string, AggregatorDeployment & MarketDeployment & TaxSimulatorDeployment>>(`../../../../src/ecosystems/evm/domains/swap-aggregator/deployments/${sample.slug}`);
    const prefix = sample.slug.toUpperCase();
    state.deployment = maps[`${prefix}_AGGREGATOR_DEPLOYMENT`];
    state.market = maps[`${prefix}_MARKET_DEPLOYMENT`];
    state.tax = maps[`${prefix}_TAX_SIMULATOR_DEPLOYMENT`];
    const active = await vi.importActual<typeof import('../../../../src/ecosystems/evm/domains/swap-aggregator/chain-support')>('../../../../src/ecosystems/evm/domains/swap-aggregator/chain-support');
    expect(active.isAggregatorChain(chainId)).toBe(true);
    expect(state.deployment!.contracts.SwapExecutor).toBe('0x650942A36cB611a50a8d518af301bb5220fFFAbc');
  } else {
    const contracts = Object.fromEntries(Object.entries(fixture!.contracts).map(([name, c]) => [name, (c as { address: Address }).address]));
    state.deployment = { chainId, abiRevision: AGGREGATOR_ABI_REVISION_PREFIX, revision: `${sample.slug}-${fixture!.artifacts.SwapExecutor.sourceHash.slice(0, 12)}-simulation`,
    contracts: contracts as AggregatorDeployment['contracts'], poolSnapshots: true, snapshotPages: true, identitySnapshots: true };
    if ('configure' in sample) sample.configure({ core: state.deployment, contracts });
    state.market = { chainId, executor: contracts.SwapExecutor, revision: `${sample.slug}-simulated-markets`, contracts: contracts as MarketDeployment['contracts'],
      poolParameters: JSON.stringify(fixture!.artifacts.TokenPriceLens.abi).includes('"name":"parameters"') };
    state.tax = { chainId, revision: `${sample.slug}-simulated-tax`, address: contracts.TaxSimulator, executor: contracts.SwapExecutor,
    quoter: contracts.FixedRouteQuoter, nativeSampleAmount: '1000000000000000' };
  }
  const contracts = { ...state.deployment!.contracts, TaxSimulator: state.tax!.address };
  // Deployed mode overrides only sample account funds/allowance, never contract code or configuration.
  overrides = { ...fixture?.overrides, [USER]: { balance: toHex(10n ** 22n) } };
  const balance = keccak256(enc('address,uint256', [USER, sample.balanceSlot]));
  const allowance = keccak256(enc('address,bytes32', [contracts.SwapExecutor, keccak256(enc('address,uint256', [USER, sample.allowanceSlot]))]));
  overrides[funding] = { stateDiff: { [balance]: toHex(10n ** 25n, { size: 32 }), [allowance]: toHex(10n ** 25n, { size: 32 }) } };
  const call = async (tx: Record<string, unknown>, method = 'eth_call') => {
    const start = Date.now();
    try { return await rpc(method, [tx, block, overrides]); } catch (error) {
      if (tx.to === contracts.TaxSimulator) {
        const failure = error as { message: string; data?: Hex };
        let decoded: unknown;
        try { decoded = decodeErrorResult({ abi: TAX_SIMULATOR_ABI, data: failure.data! }); } catch { /* Transport failure. */ }
        taxDiagnostics.push({ message: failure.message, decoded });
      }
      throw error;
    } finally { records.push({ method, to: tx.to as string, selector: String(tx.data).slice(0, 10), ms: Date.now() - start }); }
  };
  state.rpc = {
    readContract: async (input: { address: Address; functionName: 'allowance'; args: readonly [Address, Address] }) =>
      decodeFunctionResult({ abi: erc20Abi, functionName: input.functionName,
        data: await call({ to: input.address, data: encodeFunctionData({ ...input, abi: erc20Abi }) }) }),
    call: async (input: { to: Address; data: Hex; account?: Address; value?: bigint; gas?: bigint }) => ({
      data: await call({ to: input.to, data: input.data, from: input.account ?? USER, value: toHex(input.value ?? 0n), gas: toHex(input.gas ?? 30_000_000n) }),
    }),
    request: async ({ method, params }: { method: string; params: Record<string, unknown>[] }) => call(params[0], method),
  };
  expect(decodeFunctionResult({ abi: erc20Abi, functionName: 'balanceOf', data: await call({ to: funding,
    data: encodeFunctionData({ abi: erc20Abi, functionName: 'balanceOf', args: [USER] }) }) })).toBe(10n ** 25n);
  expect(decodeFunctionResult({ abi: erc20Abi, functionName: 'allowance', data: await call({ to: funding,
    data: encodeFunctionData({ abi: erc20Abi, functionName: 'allowance', args: [USER, contracts.SwapExecutor] }) }) })).toBe(10n ** 25n);
});

test('chain-specific missing identities and snapshots share one candidate RPC', async () => {
  const key = sample.v4;
  const before = records.length;
  const result = await new AggregatorClient(state.deployment!).readPoolsWithIdentity([
    { protocol: 0, source: CHAIN.factory2, reader: ZERO, id: padHex(sample.v2, { size: 32 }) },
    { protocol: 1, source: CHAIN.factory3, reader: ZERO, id: padHex(sample.v3, { size: 32 }) },
    { protocol: 2, source: CHAIN.manager, reader: positionManager, id: computeV4PoolId(key) },
  ]);
  expect(records.length - before).toBe(1);
  expect(result.identities.map((p) => p.valid)).toEqual([true, true, true]);
  expect(computeV4PoolId(result.identities[2].key)).toBe(computeV4PoolId(key));
  expect(result.identities.every((p) => p.snapshot.depth > 0n)).toBe(true);
  report.results.push({ label: 'identity-and-depth', rpc: 1, valid: result.identities.map((p) => p.valid) });
});
afterAll(async () => {
  await fs.mkdir(`.tmp/${sample.slug}-swap`, { recursive: true });
  await fs.writeFile(`.tmp/${sample.slug}-swap/frontend${deployed ? '-deployed' : ''}.json`, JSON.stringify({ ...report, taxDiagnostics }, (_k, v) => typeof v === 'bigint' ? v.toString() : v, 2));
});

test('cold token quote completes after source deadlines', async () => {
  const timeline: unknown[] = [], started = Date.now();
  const engine = new PoolSourceEngine(new SourceHttp(async (...args) => {
    const path = new URL(String(args[0])).pathname;
    try {
 const response = await fetch(args[0], { ...args[1], headers: { ...args[1]?.headers,
      Origin: 'http://localhost:5173', 'User-Agent': 'MuskSwap-local-validation' } });timeline.push({ path, status: response.status, ms: Date.now() - started });return response;
} catch (error) { timeline.push({ path, error: (error as Error).name, ms: Date.now() - started });throw error; }
  }));
  const service = createPoolSourceService(() => sourceProfile(), () => { throw Error('Local engine'); }, async () => engine);
  const source = createAggregatorModeQuoteSource([{ chainId, policy: policy, sourceProfile: sourceProfile }], service);
  try {
    const result = await source.quote({ chainId, account: USER,
      inputToken: { chainId, address: CHAIN.usdg, symbol: 'USDC', decimals: 6 },
      outputToken: { chainId, address: sample.cold.address, symbol: sample.cold.symbol, decimals: sample.cold.decimals },
      payAmount: '1', receiveAmount: '', quoteSide: 'exactIn', slippageBps: 100, feeMode: 'FROM_INPUT',
    }, { requestKey: 'cold-token', onProgress: (q) => timeline.push({ quote: q.outputAmount, ms: Date.now() - started }) });
    expect(BigInt(result.outputAmount!)).toBeGreaterThan(0n);
  } finally {
    engine.dispose();console.log(JSON.stringify({ label: 'cold-token', timeline, rpc: records }));
  }
});

test('real mode: source stages, candidate identity/depth, EI/EO, cached requote, prices, tax and submit payload', async () => {
  const sourceHttp: { ms?: number; status?: number }[] = [];
  const engine = new PoolSourceEngine(new SourceHttp(async (...args) => {
    const start = Date.now(), row = {};sourceHttp.push(row);
    const response = await fetch(args[0], { ...args[1], headers: { ...args[1]?.headers,
      Origin: 'http://localhost:5173', 'User-Agent': 'MuskSwap-local-validation' } });
    Object.assign(row, { ms: Date.now() - start, status: response.status });return response;
  }));
  const service = createPoolSourceService(() => sourceProfile(), () => { throw Error('Use same Worker engine locally'); }, async () => engine);
  const source = createAggregatorModeQuoteSource([{ chainId, policy: policy, sourceProfile: sourceProfile }], service);
  const token = (address: Address, symbol: string, decimals = 18) => ({ chainId, address, symbol, decimals });
  const scenarios = [
    { label: 'ETH-USDC-EI', inputToken: token(ZERO, 'ETH'), outputToken: token(CHAIN.usdg, 'USDC', 6), quoteSide: 'exactIn', payAmount: '0.001', receiveAmount: '' },
    { label: 'WETH-stable-EO', inputToken: token(funding, 'WETH'), outputToken: token(stable.address, stable.symbol, stable.decimals), quoteSide: 'exactOut', payAmount: '', receiveAmount: '0.1' },
  ] as const;
  try {
    for (const scenario of scenarios) {
      records.length = 0;sourceHttp.length = 0;
      const start = Date.now(), progress: { ms: number; output: string; input: string }[] = [];
      const context: QuoteRequestContext = { ...scenario, chainId, account: USER, slippageBps: 100, feeMode: 'FROM_INPUT' };
      const quote = await source.quote(context, { requestKey: scenario.label, onProgress: (q) => progress.push({ ms: Date.now() - start, input: q.inputAmount!, output: q.outputAmount! }) });
      const raw = quote.raw as RawAggregatorQuote;
      expect(BigInt(quote.outputAmount!)).toBeGreaterThan(0n);
      const firstAndFull = { ms: Date.now() - start, progress, rpc: [...records], http: [...sourceHttp], input: quote.inputAmount, output: quote.outputAmount };
      // Both scenarios use the same common-token query: successful protocols can
      // reuse HTTP cache and failed ones can be in cooldown. Coverage has its own audit.
      expect(sourceHttp.length).toBeLessThanOrEqual(3);
      records.length = 0;
      const cached = await source.quote({ ...context, payAmount: scenario.quoteSide === 'exactIn' ? '0.002' : '', receiveAmount: scenario.quoteSide === 'exactOut' ? '0.2' : '' },
        { requestKey: `${scenario.label}-cached`, firstOnly: true });
      expect(records).toHaveLength(1);
      expect(records[0].to?.toLowerCase()).toBe(state.deployment!.contracts.FixedRouteQuoter.toLowerCase());
      const tax = await measureAggregatorTax({ raw, account: USER, recipient: USER, diagnosticLimit: raw.request.limit });
      expect(tax.actualOutput).toBeGreaterThan(0n);
      const prices = await getTokenPrices(chainId, [scenario.inputToken, scenario.outputToken]);
      expect(prices[scenario.inputToken.address.toLowerCase()]).toBeGreaterThan(0);
      expect(prices[scenario.outputToken.address.toLowerCase()]).toBeGreaterThan(0);
      const tx = aggregatorSwapTx(raw);
      expect(tx.to).toBe(state.deployment!.contracts.SwapExecutor);
      const decoded = decodeFunctionData({ abi: EXECUTOR_ABI, data: tx.data as Hex });
      expect(decoded.functionName).toBe(scenario.quoteSide === 'exactIn' ? 'swapExactInput' : 'swapExactOutput');
      const gas = await rpc('eth_estimateGas', [{ from: USER, to: tx.to, data: tx.data, value: toHex(BigInt(tx.value ?? 0)) }, block, overrides]);
      // User-facing payload and spender use the same final builder as submission.
      const final = await buildAggregatorFinalQuote({ chainId, inputToken: scenario.inputToken, outputToken: scenario.outputToken, account: USER, quote,
        approvalMode: 'exact', publicClient: state.rpc } as Parameters<typeof buildAggregatorFinalQuote>[0]);
      if (scenario.inputToken.address !== ZERO) {
        expect(final.approval?.spender).toBe(state.deployment!.contracts.SwapExecutor);
        // Exact mode deliberately reduces the oversized fixture allowance.
        expect(final.needApprove).toBe(true);
        expect(final.approval?.decision.plan.reason).toBe('exceeds-precision-range');
        const unlimited = await buildAggregatorFinalQuote({ chainId, inputToken: scenario.inputToken, outputToken: scenario.outputToken,
          account: USER, quote, approvalMode: 'unlimited', allowanceMode: 'cache-only', publicClient: state.rpc } as Parameters<typeof buildAggregatorFinalQuote>[0]);
        expect(unlimited.needApprove).toBe(false);
      } else expect(final.needApprove).toBe(false);
      if (scenario.inputToken.address === ZERO) {
        const pathTax = await probeAggregatorPathTax(raw, new AbortController().signal);
        expect(pathTax, JSON.stringify(taxDiagnostics, (_k, v) => typeof v === 'bigint' ? v.toString() : v)).toBeDefined();
      }
      report.results.push({ label: scenario.label, firstAndFull, cached: { input: cached.inputAmount, output: cached.outputAmount },
        tax, prices, gas, plan: raw.quote.plan });
      console.log(JSON.stringify({ label: scenario.label, firstMs: progress[0]?.ms, fullMs: firstAndFull.ms,
        rpc: firstAndFull.rpc.length, http: firstAndFull.http.length, gas }));
    }
  } finally { engine.dispose(); }
});

test('forced V2/V3/V4 EI and EO routes execute against the official chain dependencies', async () => {
  const client = new AggregatorClient(state.deployment!), c = state.deployment!.contracts;
  const key = sample.v4;
  const wrap = { tokenIn: ZERO, tokenOut: CHAIN.weth, adapter: ZERO, data: '0x', context: '0x', protocol: 0 };
  const routes = [
    [wrap, { protocol: 0, adapter: c.UniswapV2Adapter, tokenIn: CHAIN.weth, tokenOut: 'v2Output' in sample ? sample.v2Output : CHAIN.usdg,
      data: enc('(address pair)', [{ pair: sample.v2 }]), context: '0x' }],
    [wrap, { protocol: 1, adapter: c.UniswapV3Adapter, tokenIn: CHAIN.weth, tokenOut: 'v3Output' in sample ? sample.v3Output : CHAIN.usdg,
      data: enc('(address pool,uint24 fee)', [{ pool: sample.v3, fee: 500 }]), context: '0x' }],
    [{ protocol: 2, adapter: c.UniswapV4Adapter, tokenIn: ZERO, tokenOut: key.currency1,
      data: enc('((address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks) key,bytes hookData)', [{ key, hookData: '0x' }]), context: '0x' }],
  ];
  for (const [protocol, legs] of routes.entries()) for (const eo of [false, true]) {
    const tokenOut = legs.at(-1)!.tokenOut as Address;
    const amount = eo ? ('exactOutputSample' in sample ? sample.exactOutputSample : 1_000_000n) : 10n ** 15n;
    const result = await client.call<RoutesResult>(c.PathQuoter, PATH_QUOTER_ABI,
      eo ? 'quoteRoutesExactOutput' : 'quoteRoutesExactInput', [{ tokenIn: ZERO, tokenOut, maxHops: 4n, routes: [legs], amount,
        context: { recipient: USER, finalTransferBps: 0, feeCollectionBps: 0, feePayoutBps: 0 } }, padHex('0x', { size: 32 }), 3_000_000n], USER);
    expect(result.result.status, JSON.stringify(result.result.failures)).toBe(0);
    const quote = result.result.quote, limit = eo ? (quote.amountIn * 101n + 99n) / 100n : quote.amountOut;
    const request = { tokenIn: ZERO, tokenOut, recipient: USER as Address, amount, limit, plan: quote.plan };
    const executed = await client.simulate(request, eo, USER);
    expect(executed.amountOutReceived).toBeGreaterThanOrEqual(eo ? amount : limit);
    const gas = await rpc('eth_estimateGas', [{ from: USER, to: c.SwapExecutor, value: toHex(eo ? limit : amount),
      data: encodeFunctionData({ abi: EXECUTOR_ABI, functionName: eo ? 'swapExactOutput' : 'swapExactInput', args: [request] }) }, block, overrides]);
    report.results.push({ label: `V${protocol + 2}-${eo ? 'EO' : 'EI'}`, quote, executed, gas });
  }
});
