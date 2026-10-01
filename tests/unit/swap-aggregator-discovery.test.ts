import { describe, it, expect, vi } from 'vitest';
import { type Address, type Hex } from 'viem';
import { CANDIDATE_BATCH_POLICY, discoverCandidatePools, type CombinedDepthReader, type DepthBatchReader, type PoolRead } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-discovery';
import { candidatePoolKey, computeV2PoolAddress, computeV3PoolAddress, computeV4PoolId, orderedTokens } from '../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import { EMPTY_BOUNDARY } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import type { Boundary, DiscoveryRequest, Pool } from '../../src/ecosystems/evm/domains/swap-aggregator/types';

const addr = (n: number) => `0x${n.toString(16).padStart(40, '0')}` as Address;
const zero = addr(0), manager = addr(99);
const template = { fee: 3000, tickSpacing: 60, hooks: zero };
const pair = (a: Address, b: Address) => orderedTokens(a, b).join(':');
function fixture(n = 7) {
  const coins = Array.from({ length: n }, (_, i) => addr(i));
  const request: DiscoveryRequest = { tokenIn: coins[0], tokenOut: coins[n - 1], intermediates: coins.slice(1, -1), maxHops: 4n,
    wrappedNative: zero, v2Sources: [], v3Sources: [], v4Sources: [{ manager, stateView: addr(98), templates: [template] }] };
  const states = new Map<Hex, { depth: bigint; state: number }>();
  function add(a: Address, b: Address, depth = 100n, state = 1, t = template): Pool {
    const [currency0, currency1] = orderedTokens(a, b);
    const pool: Pool = { protocol: 2, source: manager, reader: addr(98), pool: zero, sourceIndex: 0n, key: { currency0, currency1, ...t } };
    states.set(computeV4PoolId(pool.key), { depth, state }); return pool;
  }
  const read = vi.fn<DepthBatchReader>(async (_protocol, _source, ids) => [ids.map((id) => states.get(id)?.depth ?? 0n), ids.map((id) => states.get(id)?.state ?? 0)]);
  return { coins, request, states, add, read };
}
function oracle(coins: Address[], edges: Set<string>, hops: number, wrap: boolean) {
  const included = new Set<string>(); let found = false;
  function walk(here: Address, remaining: number, used: Set<Address>, path: string[]) {
    if (here === coins[coins.length - 1]) { found = true; path.forEach((p) => included.add(p)); return; }
    for (const next of coins) if (!used.has(next)) {
      used.add(next);
      if (remaining > 0 && edges.has(pair(here, next))) walk(next, remaining - 1, used, [...path, pair(here, next)]);
      if (wrap && [here, next].every((x) => x === zero || x === coins[1])) walk(next, remaining, used, path);
      used.delete(next);
    }
  }
  walk(coins[0], hops, new Set([coins[0]]), []);
  return { included: [...included].sort(), found };
}
describe('frontend candidate discovery', () => {
  it('processes all protocol batches sequentially without truncating or duplicating reads', async () => {
    const f = fixture(601), factory = addr(900);
    const request = { ...f.request, tokenIn: f.coins[1], intermediates: f.coins.slice(2, -1),
      v2Sources: [{ factory }], v3Sources: [{ factory, feeTiers: [100, 500, 3000, 10000] }],
      v4Sources: [{ ...f.request.v4Sources[0], templates: [100, 500, 3000, 10000, 15000].map((fee) => ({ ...template, fee })) }],
    };
    let running = 0, maximum = 0;
    const read = vi.fn<DepthBatchReader>(async (...args) => {
      running++; maximum = Math.max(maximum, running);
      await Promise.resolve();
      const result = await f.read(...args);running--;return result;
    });
    const result = await discoverCandidatePools(request, read, { initCodeHashes: { [factory]: `0x${'11'.repeat(32)}` } });
    expect(result.discoveryComplete).toBe(true);
    expect(result.currencies).toHaveLength(600);
    expect(maximum).toBe(1);
    for (const protocol of [0, 1, 2]) {
      const batches = read.mock.calls.filter(([p]) => p === protocol).map(([, , ids]) => ids);
      expect(batches.length).toBeGreaterThan(2);
      expect(batches.every((ids) => ids.length <= (protocol === 2 ? CANDIDATE_BATCH_POLICY.v4BatchSize : CANDIDATE_BATCH_POLICY.addressBatchSize))).toBe(true);
      expect(new Set(batches.flat()).size).toBe(batches.flat().length);
    }
  });
  it('reuses prefiltered positive and empty states, then caches other protocol reads for expansion', async () => {
    const f = fixture(4), p = f.add(f.coins[0], f.coins[3]), empty = f.add(f.coins[0], f.coins[1], 0n, 2);
    const reads = new Map<string, PoolRead>([[candidatePoolKey(p), { pool: p, depth: 100n, state: 1 }],
      [candidatePoolKey(empty), { pool: empty, depth: 0n, state: 2 }]]);
    const found = await discoverCandidatePools(f.request, f.read, { poolReads: reads });
    expect(found.hasRoute).toBe(true); expect(found.liquidityFiltered).toBe(true);
    const ids = f.read.mock.calls.flatMap(([, , ids]) => ids);
    expect(ids).not.toContain(computeV4PoolId(p.key)); expect(ids).not.toContain(computeV4PoolId(empty.key));
    f.read.mockClear();
    expect(await discoverCandidatePools(f.request, f.read, { poolReads: reads })).toEqual(found);
    expect(f.read).not.toHaveBeenCalled();
  });
  it('reads a compact graph once and preserves the layered result for 1–4 hops and fixed/internal boundaries', async () => {
    const f = fixture(5); const pools = f.coins.slice(0, -1).map((coin, i) => f.add(coin, f.coins[i + 1]));
    f.add(f.coins[0], f.coins[3]); f.add(f.coins[1], f.coins[4]);
    const first: Boundary = { ...EMPTY_BOUNDARY, enabled: true, tokenIn: f.coins[0], tokenOut: f.coins[1], pool: pools[0] };
    const last: Boundary = { ...EMPTY_BOUNDARY, enabled: true, tokenIn: f.coins[3], tokenOut: f.coins[4], pool: pools[3] };
    const readTogether = vi.fn<CombinedDepthReader>(async (jobs) => Promise.all(jobs.map((job) => f.read(job.protocol, job.source, job.ids))));
    const direct = vi.fn<DepthBatchReader>(async () => { throw Error('Unexpected extra RPC'); });
    for (const hops of [1, 2, 3, 4]) for (const constraints of [{}, { first, last }, { first: { ...first, internalMarket: true, adapter: addr(88), data: '0x01' as Hex }, last }]) {
      const r = { ...f.request, maxHops: BigInt(hops) };
      const expected = await discoverCandidatePools(r, f.read, constraints);
      const found = await discoverCandidatePools(r, direct, { ...constraints, readTogether });
      expect(found.hasRoute).toBe(expected.hasRoute);
      expect(found.pools.map(candidatePoolKey).sort()).toEqual(expected.pools.map(candidatePoolKey).sort());
    }
    expect(readTogether).toHaveBeenCalledTimes(12); expect(direct).not.toHaveBeenCalled();
  });
  it('keeps bounded layered reads for a large graph instead of packing unlimited work into one RPC', async () => {
    const f = fixture(46), readTogether = vi.fn<CombinedDepthReader>();
    const found = await discoverCandidatePools(f.request, f.read, { readTogether });
    expect(found.hasRoute).toBe(false); expect(readTogether).not.toHaveBeenCalled();
    expect(f.read.mock.calls.flatMap(([, , ids]) => ids)).toHaveLength(89);
  });
  it('combines a sparse preselected graph with more than six currencies without probing unrelated cross-pairs', async () => {
    const f = fixture(12), allowed = new Set<string>();
    for (const mid of f.coins.slice(1, -1)) {
      f.add(f.coins[0], mid);f.add(mid, f.coins[f.coins.length - 1]);
      allowed.add(pair(f.coins[0], mid));allowed.add(pair(mid, f.coins[f.coins.length - 1]));
    }
    const options = { pairAllowed: (a: Address, b: Address) => allowed.has(pair(a, b)),
      pairCurrencies: (a: Address) => f.coins.filter(b => allowed.has(pair(a, b))) };
    const baseline = await discoverCandidatePools(f.request, f.read, options);
    f.read.mockClear();
    const readTogether = vi.fn<CombinedDepthReader>(async jobs => Promise.all(jobs.map(job => f.read(job.protocol, job.source, job.ids))));
    const direct = vi.fn<DepthBatchReader>();
    const found = await discoverCandidatePools(f.request, direct, { ...options, readTogether });
    expect(found.pools.map(candidatePoolKey).sort()).toEqual(baseline.pools.map(candidatePoolKey).sort());
    expect(readTogether).toHaveBeenCalledOnce();expect(direct).not.toHaveBeenCalled();
    expect(f.read.mock.calls.flatMap(([, , ids]) => ids)).toHaveLength(allowed.size);
  });
  it('retains the same combined-read pool budget even for preselected graphs', async () => {
    const f = fixture(46), readTogether = vi.fn<CombinedDepthReader>();
    const found = await discoverCandidatePools(f.request, f.read, { readTogether,
      pairCurrencies: () => f.coins, pairAllowed: () => true });
    expect(found.hasRoute).toBe(false);expect(readTogether).not.toHaveBeenCalled();
    expect(f.read.mock.calls.flatMap(([, , ids]) => ids)).toHaveLength(89);
  });
  it('does not turn a failed or stale combined read into an empty candidate result', async () => {
    const f = fixture(4);
    await expect(discoverCandidatePools(f.request, f.read, { readTogether: async () => [] })).rejects.toThrow('INVALID_DEPTH_RESULT');
    await expect(discoverCandidatePools(f.request, f.read, { readTogether: async () => { throw Error('RPC unavailable'); } })).rejects.toThrow('RPC unavailable');
    let current = true;
    await expect(discoverCandidatePools(f.request, f.read, { current: () => current, readTogether: async (jobs) => {
      const result = await Promise.all(jobs.map((job) => f.read(job.protocol, job.source, job.ids))); current = false; return result;
    } })).rejects.toMatchObject({ name: 'AbortError' });
  });
  it('matches independently enumerated simple routes for 1–5 hops including free native conversion', async () => {
    let seed = 1729;
    const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32; };
    for (let sample = 0; sample < 8; sample++) {
      const f = fixture(), edges = new Set<string>();
      for (let a = 0; a < f.coins.length; a++) for (let b = a + 1; b < f.coins.length; b++) if (random() < 0.35) {
        f.add(f.coins[a], f.coins[b]); edges.add(pair(f.coins[a], f.coins[b]));
      }
      for (const hops of [1, 2, 3, 4, 5]) for (const wrap of [false, true]) {
        const r = await discoverCandidatePools({ ...f.request, maxHops: BigInt(hops), wrappedNative: wrap ? f.coins[1] : zero }, f.read, { v4BatchSize: 3 });
        const expected = oracle(f.coins, edges, hops, wrap);
        expect(r.hasRoute, `sample ${sample}, hops ${hops}, wrap ${wrap}`).toBe(expected.found);
        expect(r.pools.map((p) => pair(p.key.currency0, p.key.currency1)).sort()).toEqual(expected.included);
      }
    }
  });
  it('merges sequential small batches into a complete four-hop route', async () => {
    const f = fixture(6); for (let i = 0; i < 4; i++) f.add(f.coins[i], f.coins[i + 1]);
    let running = 0, maximum = 0;
    const read: DepthBatchReader = async (...args) => { running++; maximum = Math.max(maximum, running); await Promise.resolve(); const r = await f.read(...args); running--; return r; };
    const r = await discoverCandidatePools({ ...f.request, tokenOut: f.coins[4], intermediates: f.coins.slice(1) }, read, { v4BatchSize: 2 });
    expect(r.hasRoute).toBe(true); expect(r.pools).toHaveLength(4); expect(maximum).toBe(1);
    expect(f.read.mock.calls.every(([, , ids]) => ids.length <= 2)).toBe(true);
    expect(new Set(f.read.mock.calls.flatMap(([, , ids]) => ids)).size).toBe(f.read.mock.calls.flatMap(([, , ids]) => ids).length);
  });
  it('does not probe unrelated intermediate pairs when both endpoints are disconnected', async () => {
    const f = fixture(46); const r = await discoverCandidatePools(f.request, f.read);
    expect(r.hasRoute).toBe(false);
    expect(f.read.mock.calls.flatMap(([, , ids]) => ids)).toHaveLength(89);
  });
  it('deduplicates source/templates and filters Hook zero pools while retaining unknown reads', async () => {
    const f = fixture(2), hook = { ...template, hooks: addr(77) };
    f.add(zero, addr(1), 0n, 2); f.add(zero, addr(1), 0n, 2, hook);
    const unknown = { ...template, fee: 500 }; f.add(zero, addr(1), 0n, 3, unknown);
    const source = { ...f.request.v4Sources[0], templates: [template, template, hook, unknown] };
    const r = await discoverCandidatePools({ ...f.request, v4Sources: [source, source] }, f.read);
    expect(r.pools).toHaveLength(1); expect(r.depthStates).toEqual([3]); expect(r.liquidityFiltered).toBe(true);
    expect(r.discoveryComplete).toBe(false); expect(r.failures).toHaveLength(1);
    expect(r.pools.every((p) => p.sourceIndex === 0n)).toBe(true);
    expect(f.read.mock.calls.flatMap(([, , ids]) => ids)).toHaveLength(3);
  });
  it.each([zero, addr(77)])('budgets fixed/internal boundaries and retains initialized zero fixed pools with Hook %s', async (hooks) => {
    const f = fixture(5); const pools = f.coins.slice(0, -1).map((a, i) => f.add(a, f.coins[i + 1], i === 0 ? 0n : 100n, i === 0 ? 2 : 1, i === 0 ? { ...template, hooks } : template));
    const first: Boundary = { ...EMPTY_BOUNDARY, enabled: true, tokenIn: zero, tokenOut: addr(1), pool: pools[0] };
    const last: Boundary = { ...EMPTY_BOUNDARY, enabled: true, tokenIn: addr(3), tokenOut: addr(4), pool: pools[3] };
    const r = await discoverCandidatePools(f.request, f.read, { first, last });
    expect(r.hasRoute).toBe(true); expect(r.pools).toHaveLength(4); expect(r.depthStates[0]).toBe(2);
    expect((await discoverCandidatePools({ ...f.request, maxHops: 3n }, f.read, { first, last })).hasRoute).toBe(false);
    const internal = { ...first, internalMarket: true, adapter: addr(80), data: '0x01' as Hex };
    const ri = await discoverCandidatePools(f.request, f.read, { first: internal, last });
    expect(ri.hasRoute).toBe(true); expect(ri.pools).toHaveLength(3);
    const same = await discoverCandidatePools({ ...f.request, tokenOut: addr(1), maxHops: 1n }, f.read, { first, last: first });
    expect(same.hasRoute).toBe(true); expect(same.pools).toHaveLength(1);
  });
  it('stops scheduling on cancellation and rejects malformed or rejected batches', async () => {
    const f = fixture(); let current = true;
    const read: DepthBatchReader = async (...args) => { const r = await f.read(...args); current = false; return r; };
    await expect(discoverCandidatePools(f.request, read, { v4BatchSize: 1, current: () => current })).rejects.toMatchObject({ name: 'AbortError' });
    expect(f.read).toHaveBeenCalledTimes(1);
    await expect(discoverCandidatePools(f.request, async () => [[], []])).rejects.toThrow('AGGREGATOR_INVALID_DEPTH_RESULT');
    await expect(discoverCandidatePools(f.request, async () => { throw new Error('RPC unavailable'); })).rejects.toThrow('RPC unavailable');
  });
  it('calculates canonical Robinhood V2/V3 addresses and V4 IDs without RPC', () => {
    const weth = '0x0bd7d308f8e1639fab988df18a8011f41eacad73';
    expect(computeV2PoolAddress('0x8bceaa40b9acdfaedf85adf4ff01f5ad6517937f', '0x5d102d1e69e77591d486aa4f663b3645151bbdf6', weth,
      '0x96e8ac4277198ff8b6f785478aa9a39f403cb768dd02cbee326c3e7da348845f').toLowerCase()).toBe('0x02d356acd227e12a9573f0499f133c6e3b0af1c9');
    expect(computeV3PoolAddress('0x1f7d7550b1b028f7571e69a784071f0205fd2efa', '0xc0d6457c16cc70d6790dd43521c899c87ce02f35', weth, 3000,
      '0xe34f199b19b2b4f47f68442619d555527d244f78a3297ea89325f843f87b8b54').toLowerCase()).toBe('0xa4bdb396a69617eb7f70e2cc1ef526f7340b1b0d');
    expect(computeV4PoolId({ currency0: '0x5fc5360d0400a0fd4f2af552add042d716f1d168', currency1: '0xc0d6457c16cc70d6790dd43521c899c87ce02f35', ...template }))
      .toBe('0x5875d407a42965b0e768c8925cea290e06fa50603ef34fc99eb92a1050e6ae36');
  });
});
