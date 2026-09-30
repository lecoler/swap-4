// Read-only experiment. Hot currencies apply to V2/V3 only; product discovery is unchanged.
import assert from 'node:assert/strict';
import { decodeFunctionData, decodeFunctionResult, encodeFunctionData, toHex, type Address, type Hex } from 'viem';
import { rpc, MULTICALL, parallelMap } from '../../../../scripts/lib/robinhood-v4-validation.mjs';
import { USER } from './vm.mjs';
import type { chainFixture } from '../scripts/validate-chain.mjs';
import { AggregatorClient, type AggregatorRpc } from '../../../../src/ecosystems/evm/domains/swap-aggregator/client';
import { POOL_SNAPSHOTS_ABI } from '../../../../src/ecosystems/evm/domains/swap-aggregator/abi/PoolSnapshots';
import { PATH_QUOTER_ABI } from '../../../../src/ecosystems/evm/domains/swap-aggregator/abi/PathQuoter';
import { MULTICALL3_READ_ABI } from '../../../../src/ecosystems/evm/domains/rpc/read-multicall';
import { candidatePoolKey } from '../../../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import type { DiscoveryOptions, PoolRead } from '../../../../src/ecosystems/evm/domains/swap-aggregator/candidate-discovery';
import type { AggregatorDeployment, Candidates, DiscoveryRequest } from '../../../../src/ecosystems/evm/domains/swap-aggregator/types';
import { createAmountRouteSelector } from '../../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/amount-route-selection';
import { selectAmountAwareCandidates } from '../../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/candidate-selection';
import { ROBINHOOD_V2_FEE_PIPS } from '../../../../src/ecosystems/evm/domains/swap-aggregator/config/robinhood/sources';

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
