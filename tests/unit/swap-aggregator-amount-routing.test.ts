import { beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import { decodeAbiParameters, decodeFunctionData, encodeFunctionResult, parseAbiParameters, type Address } from 'viem';
import { createAmountRouteSelector, estimatePoolAmount } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/amount-route-selection';
import { EMPTY_BOUNDARY } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import { poolIdentity } from '../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import { enumerateCompleteRoutes } from '../../src/ecosystems/evm/domains/swap-aggregator/route-enumeration';
import { selectAggregatorCandidates } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/candidate-selection';
import { clearAggregatorRouteMemoryForTests, getAggregatorRoute, saveAggregatorRoute } from '../../src/ecosystems/evm/domains/swap-aggregator/route-cache';
import type { AggregatorRouteRecord } from '../../src/ecosystems/evm/domains/swap-aggregator/route-cache';
import type { AggregatorDeployment, Candidates, Pool, PoolSnapshot, SearchRequest } from '../../src/ecosystems/evm/domains/swap-aggregator/types';
import { AggregatorClient, type AggregatorRpc } from '../../src/ecosystems/evm/domains/swap-aggregator/client';
import { CANDIDATES_ABI } from '../../src/ecosystems/evm/domains/swap-aggregator/abi/CandidatePools';

const POOL_SNAPSHOTS_ABI = CANDIDATES_ABI.filter((entry) => entry.type === 'function'
  && (entry.name === 'readV2Snapshots' || entry.name === 'readV3Snapshots' || entry.name === 'readV4Snapshots'));
const a = (n: number) => `0x${n.toString(16).padStart(40, '0')}` as Address;
const U = 10n ** 18n, Q = 1n << 96n;
const pool = (id: number, x = 1, y = 2, fee = 3000, protocol: 0 | 1 | 2 = 1): Pool => ({
  protocol, pool: a(id), source: a(90), reader: a(91), sourceIndex: 0n,
  key: { currency0: a(x), currency1: a(y), fee, tickSpacing: 60, hooks: a(0) },
});
const snapshot = (depth = 1_000_000n * U): PoolSnapshot => ({ depth, state: 1, reserve0: depth, reserve1: depth,
  sqrtPriceX96: Q, tick: 0, lpFee: 3000, protocolFee: 0 });
function request(pools: Pool[], snapshots: PoolSnapshot[], amount = U, end = 2): SearchRequest & { candidates: Candidates } {
  return { amount, context: { recipient: a(99), finalTransferBps: 0, feeCollectionBps: 0, feePayoutBps: 0 }, depthFiltered: false,
    largestPoolIds: [poolIdentity(pools[snapshots.findIndex((s) => s.depth === snapshots.reduce((best, s) => s.depth > best ? s.depth : best, 0n))])],
    bindings: pools.map(() => ({ adapter: a(92), forwardHookData: '0x', reverseHookData: '0x', forwardContext: '0x', reverseContext: '0x' })),
    candidates: { pools, snapshots, depths: snapshots.map((s) => s.depth), depthStates: snapshots.map((s) => s.state),
      tokenIn: a(1), tokenOut: a(end), wrappedNative: a(0), currencies: [...new Set(pools.flatMap((p) => [p.key.currency0, p.key.currency1]))],
      maxHops: 4n, first: EMPTY_BOUNDARY, last: EMPTY_BOUNDARY, hasRoute: true, discoveryComplete: true, liquidityFiltered: false, failures: [] } };
}
const select = createAmountRouteSelector({ [a(90)]: 3000 });
const addressOf = (leg: ReturnType<typeof select>['routes'][number][number]) => decodeAbiParameters(parseAbiParameters('address'), leg.data)[0].toLowerCase();

describe('amount-aware indicative routes', () => {
  it('keeps a short bridge to a hook when the tick-free estimate prefers a long bridge', () => {
    const hook = { ...pool(200, 2, 3, 0, 2), key: { ...pool(200, 2, 3, 0, 2).key, hooks: a(800) } };
    const pools = [pool(100, 1, 2, 100), pool(101, 1, 4, 100), pool(102, 4, 5, 100), pool(103, 2, 5, 100), hook];
    const states = pools.map(() => snapshot());states[1] = { ...snapshot(), sqrtPriceX96: Q * 100n };
    const r = request(pools, states, U, 3);r.largestPoolIds = pools.map(poolIdentity);
    const found = select(r, r.candidates, false);
    expect(found.routes.some((route) => route.length === 2 && addressOf(route[0]) === a(100))).toBe(true);
    expect(found.routes.some((route) => route.length === 4)).toBe(true);
    expect(found.routes.length).toBeLessThanOrEqual(9);
  });
  it('preserves every hook endpoint within the route budget before duplicate bridge variants', () => {
    const bridges = [pool(100, 1, 2, 100), pool(101, 1, 2, 3000)];
    const ends = Array.from({ length: 8 }, (_, i) => ({ ...pool(200 + i, 2, 3, 0, 2),
      key: { ...pool(200 + i, 2, 3, 0, 2).key, hooks: a(800 + i) } }));
    const pools = [...bridges, ...ends], r = request(pools, pools.map(() => snapshot()), U, 3);
    r.largestPoolIds = pools.map(poolIdentity);
    const found = select(r, r.candidates, false);
    const hooks = found.routes.map((route) => decodeAbiParameters(parseAbiParameters(
      '((address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks) key,bytes hookData)'), route[route.length - 1].data)[0].key.hooks);
    expect(new Set(hooks)).toEqual(new Set(ends.map((p) => p.key.hooks)));
    expect(found.routes.length).toBeLessThanOrEqual(16);
  });
  it.each([false, true])('reserves distinct unmodelled endpoint pools instead of eight variants of the same bridge, EO=%s', (eo) => {
    const bridges = Array.from({ length: 12 }, (_, i) => pool(100 + i, 1, 2, 100 + i));
    const plain = pool(200, 2, 3, 1000, 2);
    const hook = { ...pool(201, 2, 3, 0, 2), key: { ...plain.key, fee: 0, hooks: a(998) } };
    const direct = pool(300, 1, 3, 300000, 2);
    const pools = [...bridges, plain, hook, direct], snapshots = pools.map(() => snapshot());
    const r = request(pools, snapshots, U, 3);
    if (eo) {
      // Reverse the whole trade; the fixed market is now the first sell-side pool.
      r.candidates = { ...r.candidates, tokenIn: a(3), tokenOut: a(1) };
    }
    r.largestPoolIds = [...bridges.map(poolIdentity), poolIdentity(plain), poolIdentity(direct)];
    const found = select(r, r.candidates, eo);
    expect(found.routes.length).toBeLessThanOrEqual(16);
    const ends = found.routes.map((route) => eo ? route[0] : route[route.length - 1]);
    expect(ends.some((leg) => leg.protocol === 2 && decodeAbiParameters(
      parseAbiParameters('((address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks) key,bytes hookData)'), leg.data)[0].key.hooks === a(998))).toBe(true);
  });
  it('decodes packed snapshots, including signed tick and fees, with one RPC per read', async () => {
    const data = [123n | (456n << 112n), Q | (BigInt.asUintN(24, -123n) << 160n),
      Q | (BigInt.asUintN(24, -321n) << 160n) | (500n << 184n) | (600n << 208n)];
    const call = vi.fn().mockImplementation(async (args) => {
      const decoded = decodeFunctionData({ abi: POOL_SNAPSHOTS_ABI, data: args.data });
      const i = ['readV2Snapshots', 'readV3Snapshots', 'readV4Snapshots'].indexOf(decoded.functionName);
      return { data: encodeFunctionResult({ abi: POOL_SNAPSHOTS_ABI, functionName: decoded.functionName,
        result: [{ depth: 100n, state: 1, data: data[i] }] }) };
    });
    const client = new AggregatorClient({ chainId: 4663, revision: 'snapshots', poolSnapshots: true,
      contracts: { CandidatePools: a(99) } } as AggregatorDeployment, { call } as unknown as AggregatorRpc);
    const v2 = await client.readDepthBatch(0, a(90), [a(10)]);
    expect(v2[2]![0]).toMatchObject({ reserve0: 123n, reserve1: 456n, sqrtPriceX96: 0n });
    expect((await client.readDepthBatch(1, a(90), [a(11)]))[2]![0]).toMatchObject({ sqrtPriceX96: Q, tick: -123 });
    expect((await client.readDepthBatch(2, a(90), [poolIdentity(pool(12))]))[2]![0]).toMatchObject({ tick: -321, protocolFee: 500, lpFee: 600 });
    expect(call).toHaveBeenCalledTimes(3);
  });
  it.each([false, true])('switches from low fee to high depth as amount grows, EO=%s', (eo) => {
    const r = request([pool(11, 1, 2, 500), pool(12)], [snapshot(), snapshot(10_000_000n * U)]);
    expect(addressOf(select(r, r.candidates, eo).routes[0][0])).toBe(a(11));
    const large = { ...r, amount: 500_000n * U };
    expect(addressOf(select(large, large.candidates, eo).routes[0][0])).toBe(a(12));
  });
  it.each([false, true])('retains a smaller 0.05% direct pool against a deeper 1% pool and a wrapped-token detour, EO=%s', (eo) => {
    // Six-decimal input and eighteen-decimal output. Equal spot prices isolate
    // fee/price-impact selection; the direct low-fee pool has ~223x less L.
    const pools = [pool(11, 1, 3, 500), pool(12, 1, 3, 10000), pool(13, 1, 2, 100), pool(14, 2, 3, 3000)];
    const values = [
      { ...snapshot(247_269_786_310_041n), sqrtPriceX96: Q * 50_000n },
      { ...snapshot(55_057_583_044_050_442n), sqrtPriceX96: Q * 50_000n },
      { ...snapshot(10n ** 17n), sqrtPriceX96: Q * 10_000n },
      { ...snapshot(10n ** 21n), sqrtPriceX96: Q * 5n },
    ];
    const r = request(pools, values, eo ? 2_000_000_000_000_000n : 1_000_000n, 3);
    const old = selectAggregatorCandidates(r.candidates, 1);
    expect(old.candidates.pools.map((p) => p.pool)).not.toContain(a(11));
    r.largestPoolIds = old.largestPoolIds;
    const small = select(r, r.candidates, eo);
    expect(small.routes[0].map(addressOf)).toEqual([a(11)]);
    expect(small.routes).toHaveLength(3); // Both old paths compete with the low-fee direct pool in one batch.
    const large = { ...r, amount: eo ? 100n * U : 100_000_000_000n };
    expect(select(large, large.candidates, eo).routes[0].map(addressOf)).not.toEqual([a(11)]);
  });
  it('uses reserves and direction, with integer EO round-up and no Number amount conversion', () => {
    const p = pool(11, 1, 2, 0, 0), s = { ...snapshot(), reserve0: 10_000n * U, reserve1: 30_000n * U };
    const n = 123_456_789_012_345_678_901n;
    const out = n * 997n * s.reserve1 / (s.reserve0 * 1000n + n * 997n);
    expect(estimatePoolAmount(p, s, a(1), n, false, 3000)).toBe(out);
    const required = estimatePoolAmount(p, s, a(1), out, true, 3000)!;
    expect(required).toBeLessThanOrEqual(n);
    expect(estimatePoolAmount(p, s, a(1), required, false, 3000)).toBeGreaterThanOrEqual(out);
    expect(estimatePoolAmount(p, s, a(2), n, false, 3000)).toBeLessThan(out);
    expect(estimatePoolAmount(p, s, a(1), s.reserve1, true, 3000)).toBeUndefined();
  });
  it.each([false, true])('ranks whole routes and propagates each intermediate amount, EO=%s', (eo) => {
    const pools = [pool(11, 1, 2, 0, 0), pool(12, 2, 3, 0, 0), pool(13, 1, 3, 0, 0)];
    const values = [snapshot(), { ...snapshot(), reserve1: 2_000_000n * U }, snapshot()];
    const r = request(pools, values, U, 3), found = select(r, r.candidates, eo);
    expect(found.routes[0].map(addressOf)).toEqual([a(11), a(12)]);
    expect(found.routes[0][0].tokenIn).toBe(a(1)); expect(found.routes[0][1].tokenOut).toBe(a(3));
  });
  it('retains an unmodelled baseline Hook alongside modelled routes within one batch', () => {
    const pools = Array.from({ length: 30 }, (_, i) => pool(100 + i, 1, 2, 100 + i));
    pools.push({ ...pool(200, 1, 2, 0x800000, 2), key: { ...pool(200).key, fee: 0x800000, hooks: a(999) } });
    const r = request(pools, pools.map(() => snapshot()));
    r.largestPoolIds = [poolIdentity(pools[30])];
    const result = select(r, r.candidates, false);
    expect(result.routes.length).toBeLessThanOrEqual(9); expect(result.pruned).toBe(true);
    expect(result.routes.some((route) => route[0].protocol === 2)).toBe(true);
    expect(estimatePoolAmount(pools[30], snapshot(), a(1), U, false)).toBeUndefined();
  });
  it.each([false, true])('keeps up to six original routes even when their model ranks last, EO=%s', (eo) => {
    const pools: Pool[] = [], values: PoolSnapshot[] = [];
    for (let mid = 2; mid <= 6; mid++) {
      pools.push(pool(100 + mid, 1, mid, 10000), pool(200 + mid, mid, 7, 10000));
      values.push(snapshot(), snapshot());
    }
    pools.push(pool(300, 1, 7, 10000)); values.push(snapshot());
    const r = request(pools, values, U, 7), old = selectAggregatorCandidates(r.candidates, 1);
    const original = enumerateCompleteRoutes({ ...r, ...old });
    expect(original).toHaveLength(6);
    for (let i = 0; i < 20; i++) {
      pools.push(pool(400 + i, 1, 7, 100 + i)); values.push(snapshot());
    }
    const expanded = request(pools, values, U, 7); expanded.largestPoolIds = old.largestPoolIds;
    const result = select(expanded, expanded.candidates, eo);
    expect(result.routes.length).toBeLessThanOrEqual(8);
    for (const route of original) expect(result.routes).toContainEqual(route);
  });
  it.each([false, true])('keeps fixed boundary identity and native conversion under pruning, EO=%s', (eo) => {
    const pools = [pool(11, 1, 2, 500), pool(12, 1, 2, 10000), pool(13, 2, 3, 500)];
    const r = request(pools, pools.map(() => snapshot()), U, 3);
    r.candidates.first = { ...EMPTY_BOUNDARY, enabled: true, pool: pools[1], tokenIn: a(1), tokenOut: a(2) };
    r.candidates.tokenIn = a(0); r.candidates.wrappedNative = a(1);
    const result = select(r, r.candidates, eo);
    expect(result.routes).toHaveLength(1);
    expect(result.routes[0][0].adapter).toBe(a(0));
    expect(addressOf(result.routes[0][1])).toBe(a(12));
  });
  it('never compares amounts in different currencies and does not revisit tokens or pools', () => {
    const pools = [pool(11, 1, 2, 0, 0), pool(12, 2, 4, 0, 0), pool(13, 1, 3, 0, 0), pool(14, 3, 4, 0, 0), pool(15, 2, 3, 0, 0)];
    const values = [snapshot(), snapshot(), { ...snapshot(), reserve1: 1_000_000_000n * U }, { ...snapshot(), reserve0: 1_000_000_000n * U }, snapshot()];
    const r = request(pools, values, U, 4);
    for (const route of select(r, r.candidates, false).routes) {
      const coins = [route[0].tokenIn, ...route.map((l) => l.tokenOut)];
      expect(new Set(coins).size).toBe(coins.length);
      expect(new Set(route.map(addressOf)).size).toBe(route.length);
      expect(route.length).toBeLessThanOrEqual(4);
    }
  });
  it('measures local selection latency and keeps batch work bounded on four-hop graphs', async () => {
    const pools: Pool[] = [], values: PoolSnapshot[] = [];
    for (let x = 1; x <= 5; x++) for (let y = x + 1; y <= 6; y++) for (const fee of [100, 500, 600, 3000, 10000]) {
      pools.push(pool(100 + pools.length, x, y, fee)); values.push(snapshot(BigInt(1_000_000 + fee * 100) * U));
    }
    const r = request(pools, values, 1000n * U, 6), baseline = selectAggregatorCandidates(r.candidates, 1);
    r.largestPoolIds = baseline.largestPoolIds;
    const baselineRequest = { ...r, ...baseline, bindings: baseline.candidates.pools.map(() => r.bindings[0]) };
    const rows = [];
    for (const eo of [false, true]) {
      const oldTimes: number[] = [], newTimes: number[] = [];
      let oldRoutes = 0, newRoutes = 0;
      for (let i = 0; i < 45; i++) for (const updated of i % 2 ? [true, false] : [false, true]) {
        const start = performance.now();
        if (updated) newRoutes = select(r, r.candidates, eo).routes.length;
        else oldRoutes = enumerateCompleteRoutes(baselineRequest).length;
        const elapsed = performance.now() - start;
        if (i >= 5) (updated ? newTimes : oldTimes).push(elapsed);
      }
      expect(newRoutes).toBeLessThanOrEqual(Math.min(oldRoutes, 8));
      const stats = (values: number[]) => { values.sort((a, b) => a - b); return { medianMs: values[Math.floor(values.length / 2)], p95Ms: values[Math.floor(values.length * .95)] }; };
      rows.push({ eo, pools: pools.length, currencies: 6, maxHops: 4, baseline: { routes: oldRoutes, ...stats(oldTimes) }, updated: { routes: newRoutes, ...stats(newTimes) } });
    }
    await fs.mkdir('.tmp', { recursive: true });
    await fs.writeFile(process.env.AMOUNT_ROUTING_REPORT ?? '.tmp/amount-routing-cpu-performance.json', JSON.stringify({ synthetic: true, samples: 40, rows }, null, 2));
  });
});

describe('amount winner cache', () => {
  beforeEach(clearAggregatorRouteMemoryForTests);
  const record = (amount: string, token: number): AggregatorRouteRecord => ({ id: 'amount-test', selectedAmount: amount,
    searchedAt: Date.now(), lastUsedAt: Date.now(), diagnostics: { evaluationComplete: true, prunedByK: false, liquidityFiltered: false, depthFiltered: false },
    plan: { feeNode: 0n, segments: [{ fundingAmount: 1n, amountInMax: 1n, amountOut: 1n,
      segment: { adapter: a(token), params: { tokens: [a(1), a(2)], hopData: ['0x'], context: '0x', recipient: a(99) } } }] } });
  it('selects the nearest known amount winner with no new RPC or amount in the base cache key', async () => {
    await saveAggregatorRoute(record('100', 11), () => true); await saveAggregatorRoute(record('10000', 12), () => true);
    expect((await getAggregatorRoute('amount-test', undefined, 120n))!.plan.segments[0].segment.adapter).toBe(a(11));
    expect((await getAggregatorRoute('amount-test', undefined, 9000n))!.plan.segments[0].segment.adapter).toBe(a(12));
  });
  it('does not label a plain fixed refresh as a new amount winner', async () => {
    await saveAggregatorRoute(record('100', 11), () => true);
    const updated = record('10000', 12); delete updated.selectedAmount;
    await saveAggregatorRoute(updated, () => true);
    expect((await getAggregatorRoute('amount-test'))!.amountRoutes).toHaveLength(1);
  });
});
