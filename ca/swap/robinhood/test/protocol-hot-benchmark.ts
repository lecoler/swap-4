// Read-only experiment. Hot currencies apply to V2/V3 only; product discovery is unchanged.
import assert from 'node:assert/strict';
import { decodeFunctionData, decodeFunctionResult, encodeFunctionData, toHex, type Address, type Hex } from 'viem';
import { rpc, MULTICALL, parallelMap } from '../../../../scripts/lib/robinhood-v4-validation.mjs';
import { USER } from './vm.mjs';
import type { chainFixture } from '../scripts/validate-chain.mjs';
import { AggregatorClient, type AggregatorRpc } from '../../../../src/ecosystems/evm/domains/swap-aggregator/client';
import { CANDIDATES_ABI } from '../../../../src/ecosystems/evm/domains/swap-aggregator/abi/CandidatePools';
import { PATH_QUOTER_ABI } from '../../../../src/ecosystems/evm/domains/swap-aggregator/abi/PathQuoter';
import { MULTICALL3_READ_ABI } from '../../../../src/ecosystems/evm/domains/rpc/read-multicall';
import { candidatePoolKey, computeV2PoolAddress, computeV3PoolAddress } from '../../../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import { discoverCandidatePools, type DiscoveryOptions, type PoolRead } from '../../../../src/ecosystems/evm/domains/swap-aggregator/candidate-discovery';
import type { AggregatorDeployment, Candidates, DiscoveryRequest, Pool, PoolSnapshot } from '../../../../src/ecosystems/evm/domains/swap-aggregator/types';
import { createAmountRouteSelector } from '../../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/amount-route-selection';
import { selectAmountAwareCandidates } from '../../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/candidate-selection';
import { ROBINHOOD_V2_FEE_PIPS, ROBINHOOD_POOL_INIT_CODE_HASHES } from '../../../../src/ecosystems/evm/domains/swap-aggregator/config/robinhood/sources';

const POOL_SNAPSHOTS_ABI = CANDIDATES_ABI.filter((entry) => entry.type === 'function'
  && (entry.name === 'readV2Snapshots' || entry.name === 'readV3Snapshots' || entry.name === 'readV4Snapshots'));

/** No directory/third-party data, no RPC continuation: one V2/V3 read and one call per quote direction. */
export async function benchmarkV2V3Single(f: Awaited<ReturnType<typeof chainFixture>>, deployment: AggregatorDeployment,
  request: DiscoveryRequest, amount: bigint, hot: readonly Address[], common: readonly Address[], scope = 'all-pairs', routeGas = 4_000_000n) {
  const zero = '0x0000000000000000000000000000000000000000' as Address;
  const unique = (values: readonly Address[]) => [...new Set(values.map((a) => a.toLowerCase() as Address))];
  const intermediates = unique([...common, ...hot]);
  const r = { ...request, intermediates, v4Sources: [] };
  assert.ok(scope === 'all-pairs' || scope === 'common-bridges');
  const hubs = new Set(unique(common)), ends = new Set(unique([r.tokenIn, r.tokenOut]));
  const pairAllowed = (a:Address, b:Address) => scope === 'all-pairs' || [a, b].some((token) => hubs.has(token.toLowerCase() as Address) || ends.has(token.toLowerCase() as Address));
  const coins = unique([r.tokenIn, r.tokenOut, ...intermediates, r.wrappedNative]).filter((a) => a !== zero).sort();
  const pools: Pool[] = [], hashes: Readonly<Record<string, Hex>> = ROBINHOOD_POOL_INIT_CODE_HASHES;
  for (let i = 0; i < coins.length; i++) for (const b of coins.slice(i + 1)) {
    const a = coins[i];
    if (!pairAllowed(a, b)) continue;
    for (const [sourceIndex, source] of r.v2Sources.entries()) pools.push({ protocol: 0, source: source.factory, reader: zero,
      pool: computeV2PoolAddress(source.factory, a, b, hashes[source.factory.toLowerCase()]), sourceIndex: BigInt(sourceIndex),
      key: { currency0: a, currency1: b, fee: 0, tickSpacing: 0, hooks: zero } });
    for (const [sourceIndex, source] of r.v3Sources.entries()) for (const fee of source.feeTiers) pools.push({ protocol: 1, source: source.factory, reader: zero,
      pool: computeV3PoolAddress(source.factory, a, b, fee, hashes[source.factory.toLowerCase()]), sourceIndex: BigInt(sourceIndex),
      key: { currency0: a, currency1: b, fee, tickSpacing: 0, hooks: zero } });
  }
  const groups = [0, 1].map((protocol) => pools.filter((p) => p.protocol === protocol));
  const jobs = groups.map((group, i) => ({ target: deployment.contracts.CandidatePools, allowFailure: false,
    callData: encodeFunctionData({ abi: POOL_SNAPSHOTS_ABI, functionName: i ? 'readV3Snapshots' : 'readV2Snapshots', args: [group.map((p) => p.pool)] }) }));
  const data = encodeFunctionData({ abi: MULTICALL3_READ_ABI, functionName: 'aggregate3', args: [jobs] });
  const report = { block: f.block, scope, routeGas, hotCount: unique(hot).length, commonCount: unique(common).length,
    common, hot, maxHops: r.maxHops, currencies: coins.length, pairCount: new Set(pools.map((p) => p.key.currency0 + p.key.currency1)).size,
    v2Count: groups[0].length, v3Count: groups[1].length, calldataBytes: (data.length - 2) / 2,
    candidateReads: [] as Record<string, unknown>[], quotes: [] as Record<string, unknown>[] };
  let cached: Map<string, PoolRead> | undefined;
  for (const gas of [30_000_000n, 50_000_000n]) {
    const row: Record<string, unknown> = { gasLimit: gas, rpcCount: 1 }, started = performance.now();report.candidateReads.push(row);
    const tx = { from: USER, to: MULTICALL, data, gas: toHex(gas) };
    try {
      const raw = await rpc('eth_call', [tx, f.block]) as Hex;
      row.ms = performance.now() - started;row.returnBytes = (raw.length - 2) / 2;
      const decoded = decodeFunctionResult({ abi: MULTICALL3_READ_ABI, functionName: 'aggregate3', data: raw });
      assert.ok(decoded.every((value) => value.success));
      const reads = new Map<string, PoolRead>();
      row.states = decoded.map((value, group) => {
        const values = decodeFunctionResult({ abi: POOL_SNAPSHOTS_ABI, functionName: group ? 'readV3Snapshots' : 'readV2Snapshots', data: value.returnData });
        assert.equal(values.length, groups[group].length);
        values.forEach((v, i) => {
          const snapshot: PoolSnapshot = { depth: v.depth, state: v.state, reserve0: group ? 0n : v.data & ((1n << 112n) - 1n),
            reserve1: group ? 0n : v.data >> 112n & ((1n << 112n) - 1n), sqrtPriceX96: group ? v.data & ((1n << 160n) - 1n) : 0n,
            tick: group ? Number(BigInt.asIntN(24, v.data >> 160n)) : 0, lpFee: 0, protocolFee: 0 };
          const pool = groups[group][i];reads.set(candidatePoolKey(pool), { pool, snapshot, depth: v.depth, state: v.state });
        });
        return { protocol: group, counts: [0, 1, 2, 3].map((state) => values.filter((v) => v.state === state).length) };
      });
      row.callSuccess = true;row.complete = [...reads.values()].every((v) => v.state !== 3);
      if (row.complete) cached = reads;
      try { row.estimatedGas = BigInt(await rpc('eth_estimateGas', [tx, f.block])); } catch (error) { row.estimateError = (error as Error).message; }
    } catch (error) { row.callSuccess = false;row.error = (error as Error).message;row.ms ??= performance.now() - started; }
    console.log('single-read', r.tokenOut, String(gas), JSON.stringify(row, (_k, v) => typeof v === 'bigint' ? String(v) : v));
    // The 50m comparison is diagnostic; neither call is a page/continuation.
  }
  if (!cached) return report;
  const candidates = await discoverCandidatePools(r, async () => { throw Error('Unexpected extra candidate RPC'); }, { poolReads: cached, pairAllowed });
  Object.assign(report, { candidateCount: candidates.pools.length, hasRoute: candidates.hasRoute,
    candidateProtocols: [0, 1].map((p) => candidates.pools.filter((pool) => pool.protocol === p).length) });
  if (!candidates.hasRoute) return report;
  const calls: { routes: number; calldataBytes: number; gasLimit: bigint }[] = [];
  const transport = { call: async (args: { to: Address; data: Hex; gas: bigint }) => {
    assert.equal(args.to, deployment.contracts.PathQuoter);
    const decoded = decodeFunctionData({ abi: PATH_QUOTER_ABI, data: args.data });
    assert.ok(decoded.functionName === 'quoteRoutesExactInput' || decoded.functionName === 'quoteRoutesExactOutput');
    calls.push({ routes: decoded.args[0].routes.length, calldataBytes: (args.data.length - 2) / 2, gasLimit: args.gas });
    return { data: await rpc('eth_call', [{ from: USER, to: args.to, data: args.data, gas: toHex(args.gas) }, f.block]) };
  } } as unknown as AggregatorRpc;
  const client = new AggregatorClient(deployment, transport, createAmountRouteSelector(ROBINHOOD_V2_FEE_PIPS));
  const selection = selectAmountAwareCandidates(candidates, 1);
  const prepare = { account: USER as Address, context: { recipient: USER as Address, finalTransferBps: 0, feeCollectionBps: 0, feePayoutBps: 0 } };
  let output = 0n;
  for (const eo of [false, true]) {
    if (eo && output === 0n) break;
    const row: Record<string, unknown> = { mode: eo ? 'EO' : 'EI' }, before = calls.length, started = performance.now();report.quotes.push(row);
    try {
      const result = await client.searchBatch(selection, eo ? output : amount, eo, prepare, '0x', (1n << 256n) - 1n, routeGas);
      Object.assign(row, { callSuccess: true, ...result, ...calls.at(-1), rpcCount: calls.length - before, ms: performance.now() - started });
      assert.equal(calls.length - before, 1);
      if (!eo && result.result.status === 0) output = result.result.quote.amountOut;
    } catch (error) { Object.assign(row, { callSuccess: false, error: (error as Error).message, rpcCount: calls.length - before, ms: performance.now() - started }); }
    console.log('single-quote', r.tokenOut, row.mode, 'done', row.done, 'routes', row.routes, 'gas', String(row.gasUsed), 'error', row.error ?? 'none');
  }
  return report;
}

type Discovery = (r: DiscoveryRequest, client: AggregatorClient) => Promise<Candidates>;
type Job = { method: 'readV2Snapshots' | 'readV3Snapshots' | 'readV4Snapshots'; ids: readonly Hex[] };
type Call = { phase: string; to: Address; data: Hex; gas: bigint; ms: number; bytes?: number; jobs?: Job[];
  routes?: number; evaluated?: bigint; gasUsed?: bigint; retryRequired?: boolean; error?: string; estimate?: bigint };

export async function benchmarkProtocolHot(f: Awaited<ReturnType<typeof chainFixture>>, deployment: AggregatorDeployment,
  request: DiscoveryRequest, amount: bigint, hot: readonly Address[], discover: Discovery, addressBatchSize?: number, auditSingleReadGas = false) {
  let phase = 'baseline';
  const calls: Call[] = [], rows: Record<string, unknown>[] = [];
  const transport = { call: async (args: { to: Address; data: Hex; gas: bigint }) => {
    const row: Call = { phase, ...args, ms: 0 }, start = performance.now();calls.push(row);
    try {
      const data = await rpc('eth_call', [{ from: USER, to: args.to, data: args.data, gas: toHex(args.gas) }, f.block]) as Hex;
      row.bytes = (data.length - 2) / 2;
      if (args.to.toLowerCase() === deployment.contracts.PathQuoter.toLowerCase()) {
        const decoded = decodeFunctionData({ abi: PATH_QUOTER_ABI, data: args.data });
        if (decoded.functionName === 'quoteRoutesExactInput' || decoded.functionName === 'quoteRoutesExactOutput') {
          const result = decodeFunctionResult({ abi: PATH_QUOTER_ABI, functionName: decoded.functionName, data });
          Object.assign(row, { routes: decoded.args[0].routes.length, evaluated: result.evaluated,
            gasUsed: result.gasUsed, retryRequired: result.retryRequired });
        }
      } else {
        const payloads = args.to.toLowerCase() === deployment.contracts.CandidatePools.toLowerCase() ? [args.data]
          : decodeFunctionData({ abi: MULTICALL3_READ_ABI, data: args.data }).args[0].map((c) => c.callData);
        row.jobs = payloads.map((payload) => {
          const d = decodeFunctionData({ abi: POOL_SNAPSHOTS_ABI, data: payload });
          return { method: d.functionName, ids: d.args[d.functionName === 'readV4Snapshots' ? 1 : 0] as readonly Hex[] };
        });
      }
      return { data };
    } catch (error) { row.error = (error as Error).message;throw error; } finally { row.ms = performance.now() - start; }
  } } as unknown as AggregatorRpc;
  class AuditClient extends AggregatorClient {
    captured?: { request: DiscoveryRequest; options: DiscoveryOptions };
    override discover(r: DiscoveryRequest, options: DiscoveryOptions = {}) {
      this.captured = { request: r, options };return super.discover(r, options);
    }
  }
  const selector = createAmountRouteSelector(ROBINHOOD_V2_FEE_PIPS);
  const client = new AuditClient(deployment, transport, selector);
  const prepare = { account: USER as Address, context: { recipient: USER as Address, finalTransferBps: 0, feeCollectionBps: 0, feePayoutBps: 0 } };
  const start = performance.now(), baseline = await discover(request, client);
  rows.push({ phase, stage: 'candidates', ms: performance.now() - start, candidates: baseline });
  const captured = client.captured!;
  const v4Currencies = new Set(baseline.currencies.map((c) => c.toLowerCase()));
  const v4Keys = new Set(baseline.pools.filter((p) => p.protocol === 2).map(candidatePoolKey));
  const poolReads = new Map<string, PoolRead>(captured.options.poolReads);
  baseline.pools.forEach((pool, i) => poolReads.set(candidatePoolKey(pool), {
    pool, depth: baseline.depths[i], state: baseline.depthStates[i], snapshot: baseline.snapshots?.[i],
  }));
  const quote = async (candidates: Candidates, eo: boolean, quantity: bigint) => {
    const before = calls.length, began = performance.now();
    try {
      const result = await client.search(selectAmountAwareCandidates(candidates, 1), quantity, eo, prepare);
      rows.push({ phase, stage: 'quote', eo, ms: performance.now() - began, rpcCount: calls.length - before, result });
      return result;
    } catch (error) {
      rows.push({ phase, stage: 'quote', eo, ms: performance.now() - began, rpcCount: calls.length - before, error: (error as Error).message });
    }
  };
  const baselineQuote = await quote(baseline, false, amount);
  phase = 'v2-v3-hot';
  const expandedRequest = { ...captured.request, intermediates: [...new Set([...captured.request.intermediates, ...hot].map((c) => c.toLowerCase() as Address))] };
  const began = performance.now(), before = calls.length;
  const expanded = await client.discover(expandedRequest, { ...captured.options, poolReads,
    ...(addressBatchSize ? { addressBatchSize } : {}),
    // Freeze V4 to the baseline currency set; no hot-token directory requests or template expansion.
    resolveV4Pools: undefined,
    v4TemplatesForPair: (source, a, b) => v4Currencies.has(a.toLowerCase()) && v4Currencies.has(b.toLowerCase())
      ? captured.options.v4TemplatesForPair?.(source, a, b) ?? source.templates : [],
  });
  const discoveryMs = performance.now() - began;
  assert.ok(expanded.pools.filter((p) => p.protocol === 2).every((p) => v4Currencies.has(p.key.currency0.toLowerCase()) && v4Currencies.has(p.key.currency1.toLowerCase())));
  assert.ok(calls.slice(before).every((c) => !c.jobs?.some((j) => j.method === 'readV4Snapshots')),
    'Experiment expanded or repeated V4 reads');
  assert.ok([...v4Keys].every((id) => expanded.pools.some((p) => candidatePoolKey(p) === id)), 'Lost a baseline V4 pool');
  rows.push({ phase, stage: 'candidates', ms: discoveryMs, rpcCount: calls.length - before, candidates: expanded });
  const expandedQuote = await quote(expanded, false, amount);
  const target = baselineQuote?.status === 0 ? baselineQuote.quote.amountOut : expandedQuote?.quote.amountOut;
  if (target && target > 0n) await quote(expanded, true, target);

  // Estimate the largest existing batch per protocol. These extra RPCs are diagnostics only.
  const largest = new Map<string, Call>();
  for (const call of calls.filter((c) => c.phase === 'v2-v3-hot' && c.jobs)) {
    const key = call.jobs!.map((j) => j.method).join(':'), count = call.jobs!.reduce((n, j) => n + j.ids.length, 0);
    const old = largest.get(key), oldCount = old?.jobs?.reduce((n, j) => n + j.ids.length, 0) ?? -1;
    if (count > oldCount) largest.set(key, call);
  }
  const measured = addressBatchSize ? calls.filter((c) => c.phase === 'v2-v3-hot' && c.jobs) : [...largest.values()];
  await parallelMap(measured, async (call: Call) => {
 try {
    call.estimate = BigInt(await rpc('eth_estimateGas', [{ from: USER, to: call.to, data: call.data, gas: toHex(call.gas) }, f.block]));
  } catch (error) { call.error = `estimate: ${(error as Error).message}`; }
}, 2);

  // Replay all actually probed V2/V3 addresses in ONE Multicall3 to distinguish
  // inherent EVM cost from the current frontend's conservative 128-address batching.
  const ids = { readV2Snapshots: new Set<Hex>(), readV3Snapshots: new Set<Hex>() };
  for (const call of calls) for (const job of call.jobs ?? []) if (job.method !== 'readV4Snapshots') job.ids.forEach((id) => ids[job.method].add(id));
  const jobs = Object.entries(ids).filter(([, values]) => values.size).map(([method, values]) => ({
    target: deployment.contracts.CandidatePools, allowFailure: false,
    callData: encodeFunctionData({ abi: POOL_SNAPSHOTS_ABI, functionName: method as keyof typeof ids, args: [[...values]] }),
  }));
  const data = encodeFunctionData({ abi: MULTICALL3_READ_ABI, functionName: 'aggregate3', args: [jobs] });
  const combined: Record<string, unknown> = { v2Count: ids.readV2Snapshots.size, v3Count: ids.readV3Snapshots.size,
    calldataBytes: (data.length - 2) / 2, gasLimit: 50_000_000n };
  const tx = { from: USER, to: MULTICALL, data, gas: toHex(50_000_000n) }, combinedStart = performance.now();
  try {
    const result = await rpc('eth_call', [tx, f.block]) as Hex;
    combined.ms = performance.now() - combinedStart;combined.bytes = (result.length - 2) / 2;
    const decoded = decodeFunctionResult({ abi: MULTICALL3_READ_ABI, functionName: 'aggregate3', data: result });
    assert.ok(decoded.every((r) => r.success));
    combined.states = decoded.map((r, i) => {
      const method = decodeFunctionData({ abi: POOL_SNAPSHOTS_ABI, data: jobs[i].callData }).functionName;
      const values = decodeFunctionResult({ abi: POOL_SNAPSHOTS_ABI, functionName: method, data: r.returnData });
      return { method, count: values.length, counts: [0, 1, 2, 3].map((state) => values.filter((v) => v.state === state).length) };
    });
    combined.callSuccess = true;
    try { combined.gasEstimate = BigInt(await rpc('eth_estimateGas', [tx, f.block])); } catch (error) { combined.estimateError = (error as Error).message; }
    if (auditSingleReadGas) {
      // eth_call success and estimateGas failure are distinct observations. Find
      // a call budget empirically instead of labelling an estimator error OOG.
      let low = 21_000n, high = 50_000_000n;
      const attempts: { gas: bigint; success: boolean; error?: string }[] = [];
      while (high - low > 250_000n) {
        const gas = (low + high) / 2n;
        try {
          const result = await rpc('eth_call', [{ ...tx, gas: toHex(gas) }, f.block]) as Hex;
          const values = decodeFunctionResult({ abi: MULTICALL3_READ_ABI, functionName: 'aggregate3', data: result });
          assert.ok(values.every((r) => r.success));high = gas;attempts.push({ gas, success: true });
        } catch (error) {
          const message = (error as Error).message;
          if (!/out of gas|gas required|Multicall3: call failed/i.test(message)) throw error;
          low = gas;attempts.push({ gas, success: false, error: message });
        }
      }
      Object.assign(combined, { callGasFailure: low, callGasSuccess: high, attempts });
    }
  } catch (error) { combined.ms ??= performance.now() - combinedStart;combined.error = (error as Error).message;combined.callSuccess ??= false; }
  return { block: f.block, hotCount: new Set(hot.map((a) => a.toLowerCase())).size, hot, maxHops: request.maxHops, addressBatchSize: addressBatchSize ?? 128,
    rows, calls: calls.map(({ data, jobs, ...call }) => ({ ...call, calldataBytes: (data.length - 2) / 2,
      jobs: jobs?.map((j) => ({ method: j.method, count: j.ids.length })) })), combined };
}
