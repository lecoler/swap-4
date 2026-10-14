import fs from 'node:fs/promises';
import { beforeAll, afterAll, expect, test, vi } from 'vitest';
import { encodeAbiParameters, parseAbiParameters, encodeFunctionData, decodeFunctionResult, erc20Abi, keccak256, toHex, type Address, type Hex } from 'viem';
import { CHAIN, RPC, DEPLOYMENT, pgpDeployment } from '../scripts/deployment.mjs';
import { verifyFrontendAbi } from '../../shared/generate-frontend.mjs';
import { AggregatorClient } from '../../../../src/ecosystems/evm/domains/swap-aggregator/client';
import { createDiscoveryRequest } from '../../../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import { createAggregatorModeQuoteSource } from '../../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/quote-source';
import { getTokenPrices } from '../../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/market-prices';
import { probeAggregatorPathTax } from '../../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/tax-simulation';
import { measureAggregatorTax } from '../../../../src/ecosystems/evm/domains/swap-aggregator/dynamic-tax';
import { aggregatorSwapTx } from '../../../../src/ecosystems/evm/domains/swap-aggregator/final-quote';
import { EXECUTOR_ABI } from '../../../../src/ecosystems/evm/domains/swap-aggregator/abi/SwapExecutor';
import { AGGREGATOR_ABI_REVISION_PREFIX } from '../../../../src/ecosystems/evm/domains/swap-aggregator/abi/version';
import type { AggregatorDeployment, RawAggregatorQuote } from '../../../../src/ecosystems/evm/domains/swap-aggregator/types';
import type { MarketDeployment } from '../../../../src/ecosystems/evm/domains/swap-aggregator/market-types';
import type { TaxSimulatorDeployment } from '../../../../src/ecosystems/evm/domains/swap-aggregator/tax-simulator-config';
import { USER, ZERO } from '../../robinhood/test/vm.mjs';

const state = vi.hoisted(() => ({ deployment: undefined as AggregatorDeployment | undefined, market: undefined as MarketDeployment | undefined,
  tax: undefined as TaxSimulatorDeployment | undefined, rpc: undefined as unknown }));
vi.mock('../../../../src/ecosystems/evm/domains/swap-aggregator/deployments/pgp', () => ({
  get PGP_AGGREGATOR_DEPLOYMENT() { return state.deployment; }, get PGP_MARKET_DEPLOYMENT() { return state.market; },
  get PGP_TAX_SIMULATOR_DEPLOYMENT() { return state.tax; },
}));
vi.mock('../../../../src/ecosystems/evm/domains/swap-aggregator/chain-support', () => ({ isAggregatorChain: (chainId: number) => chainId === 860621 }));
vi.mock('../../../../src/ecosystems/evm/domains/rpc/public-read-client', () => ({ createPublicReadClient: () => state.rpc }));
const sourceSubscribe = vi.hoisted(() => vi.fn(() => { throw Error('PGP must not request Worker sources'); }));
vi.mock('../../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/service', () => ({
  createPoolSourceService: () => ({ subscribe: sourceSubscribe, dispose: () => undefined }),
}));
const deployed = process.env.AGGREGATOR_TEST_DEPLOYED === '1';
const records: { to: string; selector: string; ms: number }[] = [], results: unknown[] = [];
let overrides: Record<string, unknown>, block: Hex;
const enc = (type: string, values: unknown[]) => encodeAbiParameters(parseAbiParameters(type), values);
async function rpc(method: string, params: unknown[]) {
  const response = await fetch(RPC, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(60000) });
  const body = await response.json();if (body.error) throw Object.assign(new Error(body.error.message), { data: body.error.data });return body.result;
}
beforeAll(async () => {
  expect(await rpc('eth_chainId', [])).toBe(toHex(860621));block = await rpc('eth_blockNumber', []);
  const fixture = await pgpDeployment();await verifyFrontendAbi(fixture.artifacts);
  if (deployed) {
    const maps = await vi.importActual<typeof import('../../../../src/ecosystems/evm/domains/swap-aggregator/deployments/pgp')>('../../../../src/ecosystems/evm/domains/swap-aggregator/deployments/pgp');
    state.deployment = maps.PGP_AGGREGATOR_DEPLOYMENT;state.market = maps.PGP_MARKET_DEPLOYMENT;state.tax = maps.PGP_TAX_SIMULATOR_DEPLOYMENT;
  } else {
    const contracts = Object.fromEntries(Object.entries(fixture.contracts).map(([k, v]) => [k, (v as { address: Address }).address]));
    state.deployment = { chainId: 860621, revision: `pgp-${fixture.artifacts.SwapExecutor.sourceHash}`, abiRevision: AGGREGATOR_ABI_REVISION_PREFIX,
      contracts: contracts as AggregatorDeployment['contracts'], poolSnapshots: true, snapshotPages: true, identitySnapshots: true };
    DEPLOYMENT.frontend({ core: state.deployment, contracts });
    state.market = { chainId: 860621, executor: contracts.SwapExecutor, revision: 'pgp-test', contracts: contracts as MarketDeployment['contracts'],
      poolParameters: JSON.stringify(fixture.artifacts.TokenPriceLens.abi).includes('"name":"parameters"') };
    state.tax = { chainId: 860621, address: contracts.TaxSimulator, executor: contracts.SwapExecutor, quoter: contracts.FixedRouteQuoter,
      revision: 'pgp-test', nativeSampleAmount: '1000000000000000' };
  }
  expect(state.deployment).toBeDefined();
  overrides = { ...deployed ? {} : fixture.overrides, [USER]: { balance: toHex(10n ** 22n) } };
  const call = async (tx: Record<string, unknown>) => {
    const started = Date.now();
    try { return await rpc('eth_call', [tx, block, overrides]); }
    finally { records.push({ to: String(tx.to), selector: String(tx.data).slice(0, 10), ms: Date.now() - started }); }
  };
  state.rpc = { call: async (tx: { to: Address; data: Hex; account?: Address; value?: bigint; gas?: bigint }) => ({
    data: await call({ to: tx.to, data: tx.data, from: tx.account ?? USER, value: toHex(tx.value ?? 0n), gas: toHex(tx.gas ?? 30_000_000n) }),
  }) };
  // Discover only simulated user balance/allowance slots; no wallet keys or real state writes.
  const amount = 10n ** 25n;
  for (const token of [CHAIN.weth, CHAIN.fist]) {
    const mapping: Record<string, Hex> = {};
    for (let i = 0n; i < 64n; i++) {
      const ownerKey = keccak256(enc('address,uint256', [USER, i]));
      mapping[ownerKey] = toHex(amount + i, { size: 32 });
      mapping[keccak256(enc('address,bytes32', [state.deployment!.contracts.SwapExecutor, ownerKey]))] = toHex(amount + i, { size: 32 });
    }
    const read = async (functionName: 'balanceOf' | 'allowance', args: Address[]) => BigInt(await rpc('eth_call', [{ to: token,
      data: encodeFunctionData({ abi: erc20Abi, functionName, args: args as [Address, Address] }) }, block, { ...overrides, [token]: { stateDiff: mapping } }]));
    const balanceSlot = await read('balanceOf', [USER]) - amount, allowanceSlot = await read('allowance', [USER, state.deployment!.contracts.SwapExecutor]) - amount;
    expect(balanceSlot >= 0n && balanceSlot < 64n && allowanceSlot >= 0n && allowanceSlot < 64n).toBe(true);
    overrides[token] = { stateDiff: {
      [keccak256(enc('address,uint256', [USER, balanceSlot]))]: toHex(amount, { size: 32 }),
      [keccak256(enc('address,bytes32', [state.deployment!.contracts.SwapExecutor, keccak256(enc('address,uint256', [USER, allowanceSlot]))]))]: toHex(amount, { size: 32 }),
    } };
  }
});
test('factory discovery and live reserves use one RPC', async () => {
  records.length = 0;
  const candidates = await new AggregatorClient(state.deployment!).discover(createDiscoveryRequest(860621, ZERO, CHAIN.fist));
  expect(records).toHaveLength(1);expect(candidates.hasRoute).toBe(true);expect(candidates.pools).toHaveLength(3);
  expect(candidates.pools.every((p) => p.protocol === 0)).toBe(true);expect(candidates.depths.every((n) => n > 0n)).toBe(true);
  results.push({ label: 'candidate', rpc: [...records], pools: candidates.pools });
});
test('local mode EI/EO buy/sell, cached requote, prices, real execution and tax', async () => {
  const source = createAggregatorModeQuoteSource();
  const token = (address: Address, symbol: string) => ({ chainId: 860621, address, symbol, decimals: 18 });
  for (const [input, output] of [[token(ZERO, 'PGA'), token(CHAIN.fist, 'FIST')], [token(CHAIN.fist, 'FIST'), token(ZERO, 'PGA')]]) {
    for (const side of ['exactIn', 'exactOut'] as const) {
      records.length = 0;const start = Date.now();
      const context = { chainId: 860621, account: USER, inputToken: input, outputToken: output, payAmount: side === 'exactIn' ? '0.001' : '',
        receiveAmount: side === 'exactOut' ? '0.0001' : '', quoteSide: side, slippageBps: 100, feeMode: 'FROM_INPUT' as const };
      const quote = await source.quote(context, { requestKey: `${input.symbol}-${side}` });
      const raw = quote.raw as RawAggregatorQuote, quoteRpc = [...records], ms = Date.now() - start;
      expect(raw.quote.amountOut).toBeGreaterThan(0n);expect(sourceSubscribe).not.toHaveBeenCalled();
      expect(quoteRpc.filter((r) => r.to === state.deployment!.contracts.CandidatePools)).toHaveLength(1);
      expect(quoteRpc.filter((r) => r.to === state.deployment!.contracts.PathQuoter)).toHaveLength(1);
      const tx = aggregatorSwapTx(raw), value = BigInt(tx.value ?? 0);
      const returned = await rpc('eth_call', [{ from: USER, to: tx.to, data: tx.data, value: toHex(value), gas: toHex(12_000_000n) }, block, overrides]);
      const swap = decodeFunctionResult({ abi: EXECUTOR_ABI, functionName: side === 'exactIn' ? 'swapExactInput' : 'swapExactOutput', data: returned });
      expect(swap.amountOutReceived).toBeGreaterThanOrEqual(side === 'exactOut' ? raw.request.amount : raw.request.limit);
      expect(swap.amountInSpent).toBeLessThanOrEqual(side === 'exactOut' ? raw.request.limit : raw.request.amount);
      const prices = await getTokenPrices(860621, [input, output], { quoteResult: quote });
      expect(prices[input.address.toLowerCase()]).toBeGreaterThan(0);expect(prices[output.address.toLowerCase()]).toBeGreaterThan(0);
      const tax = await measureAggregatorTax({ raw, account: USER, recipient: USER, diagnosticLimit: raw.request.limit });
      expect(tax.actualOutput).toBeGreaterThan(0n);
      if (input.address === ZERO && side === 'exactIn') expect(await probeAggregatorPathTax(raw, new AbortController().signal)).toBeDefined();
      records.length = 0;
      await source.quote({ ...context, payAmount: side === 'exactIn' ? '0.002' : '', receiveAmount: side === 'exactOut' ? '0.0002' : '' }, { requestKey: 'cached', firstOnly: true });
      expect(records).toHaveLength(1);expect(records[0].to).toBe(state.deployment!.contracts.FixedRouteQuoter);
      results.push({ input: input.symbol, output: output.symbol, side, ms, quoteRpc, prices, swap, tax });
    }
  }
});
afterAll(async () => { await fs.mkdir('.tmp/pgp-swap', { recursive: true });await fs.writeFile(`.tmp/pgp-swap/frontend${deployed ? '-deployed' : ''}.json`,
  JSON.stringify({ block, deployed, results }, (_k, v) => typeof v === 'bigint' ? v.toString() : v, 2)); });
