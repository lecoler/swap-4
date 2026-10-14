import fs from 'node:fs/promises';
import { beforeAll, afterAll, expect, test, vi } from 'vitest';
import { encodeAbiParameters, parseAbiParameters, keccak256, toHex, decodeFunctionData, decodeErrorResult, encodeFunctionData, decodeFunctionResult, erc20Abi, padHex, type Address, type Hex } from 'viem';
import { AggregatorClient } from '../../../../src/ecosystems/evm/domains/swap-aggregator/client';
import { computeV4PoolId } from '../../../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import { ETHEREUM_V4_POSITION_MANAGERS } from '../../../../src/ecosystems/evm/domains/swap-aggregator/config/ethereum';
import { ethereumDeployment, CHAIN, RPC } from '../scripts/deployment.mjs';
import { USER, ZERO } from '../../robinhood/test/vm.mjs';
import { createAggregatorModeQuoteSource } from '../../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/quote-source';
import { createPoolSourceService } from '../../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/service';
import { PoolSourceEngine } from '../../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/engine';
import { SourceHttp } from '../../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/providers';
import { probeAggregatorPathTax } from '../../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/tax-simulation';
import { ethereumSourceProfile, ETHEREUM_DISCOVERY_POLICY } from '../../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/config/ethereum';
import { getTokenPrices } from '../../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/market-prices';
import { measureAggregatorTax } from '../../../../src/ecosystems/evm/domains/swap-aggregator/dynamic-tax';
import { aggregatorSwapTx, buildAggregatorFinalQuote } from '../../../../src/ecosystems/evm/domains/swap-aggregator/final-quote';
import { EXECUTOR_ABI } from '../../../../src/ecosystems/evm/domains/swap-aggregator/abi/SwapExecutor';
import { TAX_SIMULATOR_ABI } from '../../../../src/ecosystems/evm/domains/swap-aggregator/abi/TaxSimulator';
import type { AggregatorDeployment, RawAggregatorQuote } from '../../../../src/ecosystems/evm/domains/swap-aggregator/types';
import type { MarketDeployment } from '../../../../src/ecosystems/evm/domains/swap-aggregator/market-types';
import type { TaxSimulatorDeployment } from '../../../../src/ecosystems/evm/domains/swap-aggregator/tax-simulator-config';
import type { QuoteRequestContext } from '../../../../src/ecosystems/evm/domains/quotes/quote-source';

const state = vi.hoisted(() => ({ deployment: undefined as AggregatorDeployment | undefined, market: undefined as MarketDeployment | undefined,
  tax: undefined as TaxSimulatorDeployment | undefined, rpc: undefined as unknown }));
vi.mock('../../../../src/ecosystems/evm/domains/swap-aggregator/deployments/ethereum', () => ({
  get ETHEREUM_AGGREGATOR_DEPLOYMENT() { return state.deployment; },
  get ETHEREUM_MARKET_DEPLOYMENT() { return state.market; },
  get ETHEREUM_TAX_SIMULATOR_DEPLOYMENT() { return state.tax; },
}));
vi.mock('../../../../src/ecosystems/evm/domains/swap-aggregator/chain-support', () => ({
  isAggregatorChain: (id: number) => id === 1 || id === 4663,
}));
vi.mock('../../../../src/ecosystems/evm/domains/rpc/public-read-client', () => ({
  createPublicReadClient: (chainId: number) => { expect(chainId).toBe(1);return state.rpc; },
}));

const enc = (type: string, values: readonly unknown[]) => encodeAbiParameters(parseAbiParameters(type), values);
const dai = '0x6b175474e89094c44da98b954eedeac495271d0f' as Address;
const uni = '0x1f9840a85d5af5bf1d1762f925bdaddc4201f984' as Address;
const deployed = process.env.AGGREGATOR_TEST_DEPLOYED === '1';
const report: { chainId: number; deployed: boolean; block?: string; results: unknown[] } = { chainId: 1, deployed, results: [] };
const records: { method: string; to?: string; selector?: string; ms: number }[] = [];
const taxDiagnostics: unknown[] = [];
let overrides: Record<string, unknown>, block: string;
async function rpc(method: string, params: unknown[]) {
  const response = await fetch(RPC, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(60000) });
  const body = await response.json();if (body.error) throw Object.assign(new Error(body.error.message), { data: body.error.data });return body.result;
}
beforeAll(async () => {
  const fixture = deployed ? undefined : await ethereumDeployment();
  block = await rpc('eth_blockNumber', []);report.block = block;
  expect(await rpc('eth_chainId', [])).toBe('0x1');
  if (deployed) {
    const maps = await vi.importActual<typeof import('../../../../src/ecosystems/evm/domains/swap-aggregator/deployments/ethereum')>('../../../../src/ecosystems/evm/domains/swap-aggregator/deployments/ethereum');
    state.deployment = maps.ETHEREUM_AGGREGATOR_DEPLOYMENT;
    state.market = maps.ETHEREUM_MARKET_DEPLOYMENT;
    state.tax = maps.ETHEREUM_TAX_SIMULATOR_DEPLOYMENT;
    const active = await vi.importActual<typeof import('../../../../src/ecosystems/evm/domains/swap-aggregator/chain-support')>('../../../../src/ecosystems/evm/domains/swap-aggregator/chain-support');
    expect(active.isAggregatorChain(1)).toBe(true);
    expect(state.deployment!.contracts.SwapExecutor).toBe('0x650942A36cB611a50a8d518af301bb5220fFFAbc');
  } else {
    const contracts = Object.fromEntries(Object.entries(fixture!.contracts).map(([name, c]) => [name, (c as { address: Address }).address]));
    state.deployment = { chainId: 1, revision: `ethereum-${fixture!.artifacts.SwapExecutor.sourceHash.slice(0, 12)}-simulation`,
    contracts: contracts as AggregatorDeployment['contracts'], poolSnapshots: true, snapshotPages: true, identitySnapshots: true };
    state.market = { chainId: 1, executor: contracts.SwapExecutor, revision: 'ethereum-simulated-markets', contracts: contracts as MarketDeployment['contracts'] };
    state.tax = { chainId: 1, revision: 'ethereum-simulated-tax', address: contracts.TaxSimulator, executor: contracts.SwapExecutor,
    quoter: contracts.FixedRouteQuoter, nativeSampleAmount: '1000000000000000' };
  }
  const contracts = { ...state.deployment!.contracts, TaxSimulator: state.tax!.address };
  // Deployed mode overrides only sample account funds/allowance, never contract code or configuration.
  overrides = { ...fixture?.overrides, [USER]: { balance: toHex(10n ** 22n) } };
  const balance = keccak256(enc('address,uint256', [USER, 2n]));
  const allowance = keccak256(enc('address,bytes32', [contracts.SwapExecutor, keccak256(enc('address,uint256', [USER, 3n]))]));
  overrides[dai] = { stateDiff: { [balance]: toHex(10n ** 25n, { size: 32 }), [allowance]: toHex(10n ** 25n, { size: 32 }) } };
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
});

test('Ethereum missing identities and snapshots share one candidate RPC', async () => {
  const key = { currency0: ZERO, currency1: CHAIN.usdg, fee: 500, tickSpacing: 10, hooks: ZERO };
  const before = records.length;
  const result = await new AggregatorClient(state.deployment!).readPoolsWithIdentity([
    { protocol: 0, source: CHAIN.factory2, reader: ZERO, id: padHex('0xb4e16d0168e52d35cacd2c6185b44281ec28c9dc', { size: 32 }) },
    { protocol: 1, source: CHAIN.factory3, reader: ZERO, id: padHex('0x88e6a0c2ddd26feeb64f039a2c41296fcb3f5640', { size: 32 }) },
    { protocol: 2, source: CHAIN.manager, reader: ETHEREUM_V4_POSITION_MANAGERS[CHAIN.manager as keyof typeof ETHEREUM_V4_POSITION_MANAGERS], id: computeV4PoolId(key) },
  ]);
  expect(records.length - before).toBe(1);
  expect(result.identities.map((p) => p.valid)).toEqual([true, true, true]);
  expect(computeV4PoolId(result.identities[2].key)).toBe(computeV4PoolId(key));
  expect(result.identities.every((p) => p.snapshot.depth > 0n)).toBe(true);
  report.results.push({ label: 'identity-and-depth', rpc: 1, valid: result.identities.map((p) => p.valid) });
});
afterAll(async () => {
  await fs.mkdir('.tmp/ethereum-subgraph', { recursive: true });
  await fs.writeFile(`.tmp/ethereum-subgraph/frontend${deployed ? '-deployed' : ''}.json`, JSON.stringify({ ...report, taxDiagnostics }, (_k, v) => typeof v === 'bigint' ? v.toString() : v, 2));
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
  const service = createPoolSourceService(() => ethereumSourceProfile(), () => { throw Error('Local engine'); }, async () => engine);
  const source = createAggregatorModeQuoteSource([{ chainId: 1, policy: ETHEREUM_DISCOVERY_POLICY, sourceProfile: ethereumSourceProfile }], service);
  try {
    const result = await source.quote({ chainId: 1, account: USER,
      inputToken: { chainId: 1, address: CHAIN.usdg, symbol: 'USDC', decimals: 6 },
      outputToken: { chainId: 1, address: '0x2ce17d91b9fcdd59bb26a3f4f835d3640881eb18', symbol: 'SAMPLE', decimals: 18 },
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
  const service = createPoolSourceService(() => ethereumSourceProfile(), () => { throw Error('Use same Worker engine locally'); }, async () => engine);
  const source = createAggregatorModeQuoteSource([{ chainId: 1, policy: ETHEREUM_DISCOVERY_POLICY, sourceProfile: ethereumSourceProfile }], service);
  const token = (address: Address, symbol: string, decimals = 18) => ({ chainId: 1, address, symbol, decimals });
  const scenarios = [
    { label: 'ETH-USDC-EI', inputToken: token(ZERO, 'ETH'), outputToken: token(CHAIN.usdg, 'USDC', 6), quoteSide: 'exactIn', payAmount: '0.001', receiveAmount: '' },
    { label: 'DAI-UNI-EO', inputToken: token(dai, 'DAI'), outputToken: token(uni, 'UNI'), quoteSide: 'exactOut', payAmount: '', receiveAmount: '0.1' },
  ] as const;
  try {
    for (const scenario of scenarios) {
      records.length = 0;sourceHttp.length = 0;
      const start = Date.now(), progress: { ms: number; output: string; input: string }[] = [];
      const context: QuoteRequestContext = { ...scenario, chainId: 1, account: USER, slippageBps: 100, feeMode: 'FROM_INPUT' };
      const quote = await source.quote(context, { requestKey: scenario.label, onProgress: (q) => progress.push({ ms: Date.now() - start, input: q.inputAmount!, output: q.outputAmount! }) });
      const raw = quote.raw as RawAggregatorQuote;
      expect(BigInt(quote.outputAmount!)).toBeGreaterThan(0n);
      const firstAndFull = { ms: Date.now() - start, progress, rpc: [...records], http: [...sourceHttp], input: quote.inputAmount, output: quote.outputAmount };
      expect(sourceHttp.length).toBe(scenario.label === 'DAI-UNI-EO' ? 4 : 3);
      expect(sourceHttp.every((request) => request.status === 200)).toBe(true);
      records.length = 0;
      const cached = await source.quote({ ...context, payAmount: scenario.quoteSide === 'exactIn' ? '0.002' : '', receiveAmount: scenario.quoteSide === 'exactOut' ? '0.2' : '' },
        { requestKey: `${scenario.label}-cached`, firstOnly: true });
      expect(records).toHaveLength(1);
      expect(records[0].to?.toLowerCase()).toBe(state.deployment!.contracts.FixedRouteQuoter.toLowerCase());
      const tax = await measureAggregatorTax({ raw, account: USER, recipient: USER, diagnosticLimit: raw.request.limit });
      expect(tax.actualOutput).toBeGreaterThan(0n);
      const prices = await getTokenPrices(1, [scenario.inputToken, scenario.outputToken]);
      expect(prices[scenario.inputToken.address.toLowerCase()]).toBeGreaterThan(0);
      expect(prices[scenario.outputToken.address.toLowerCase()]).toBeGreaterThan(0);
      const tx = aggregatorSwapTx(raw);
      expect(tx.to).toBe(state.deployment!.contracts.SwapExecutor);
      const decoded = decodeFunctionData({ abi: EXECUTOR_ABI, data: tx.data as Hex });
      expect(decoded.functionName).toBe(scenario.quoteSide === 'exactIn' ? 'swapExactInput' : 'swapExactOutput');
      const gas = await rpc('eth_estimateGas', [{ from: USER, to: tx.to, data: tx.data, value: toHex(BigInt(tx.value ?? 0)) }, block, overrides]);
      // User-facing payload and spender use the same final builder as submission.
      const final = await buildAggregatorFinalQuote({ chainId: 1, inputToken: scenario.inputToken, outputToken: scenario.outputToken, account: USER, quote,
        approvalMode: 'exact', publicClient: state.rpc } as Parameters<typeof buildAggregatorFinalQuote>[0]);
      if (scenario.inputToken.address !== ZERO) {
        expect(final.approval?.spender).toBe(state.deployment!.contracts.SwapExecutor);
        // Exact mode deliberately reduces the oversized fixture allowance.
        expect(final.needApprove).toBe(true);
        expect(final.approval?.decision.plan.reason).toBe('exceeds-precision-range');
        const unlimited = await buildAggregatorFinalQuote({ chainId: 1, inputToken: scenario.inputToken, outputToken: scenario.outputToken,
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
