import { afterEach, describe, expect, it, vi } from 'vitest';
import { encodeFunctionResult, parseAbi, type Address, type Hex } from 'viem';
import { MULTICALL3_READ_ABI } from '../../src/ecosystems/evm/domains/rpc/read-multicall';
import type { AggregatorClient, PoolIdentityQuery } from '../../src/ecosystems/evm/domains/swap-aggregator/client';
import { discoverCandidatePools, type DiscoveryOptions, type DepthBatchReader, type DepthReadJob } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-discovery';
import { computeV2PoolAddress, computeV3PoolAddress, computeV4PoolId, computeInfinityPoolId } from '../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import type { Candidates, DiscoveryRequest } from '../../src/ecosystems/evm/domains/swap-aggregator/types';
import { getQuoteCacheSoftTtlMs } from '../../src/ecosystems/evm/config/quote-lifetime';
import { createSourceDiscovery, makeSourceRequest } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/source-discovery';
import { createSourceCandidates } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/source-candidates';
import type { PoolSourceEvent, PoolSourceService, SourceProfile, SourcePool } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/types';
import { poolIdentityCache } from '../../src/ecosystems/evm/domains/swap-aggregator/pool-identity-cache';
import { sourceFastRoutes } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/source-fast-routes';
import { createInfinityIdentityReader } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/infinity-pool-identity';
import { SWAP_REFRESH_POLICY } from '../../src/ecosystems/evm/config/quote-lifetime';
import { selectSourceGraph } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/selection';
import { pricePath, pricePoolScope } from '../../src/ecosystems/evm/domains/swap-aggregator/price-pools';

const a = (n: number) => `0x${n.toString(16).padStart(40, '0')}` as Address;
const generic = { fee: 500, tickSpacing: 10, hooks: a(0) };
const profile: SourceProfile = { chainId: 4663, common: [a(2)], hot: [], wrappedNative: a(0), revision: 'test',
  managers: [a(10)], networks: {}, lightMs: 1, cacheMs: 30000, timeoutMs: 100 };
const request: DiscoveryRequest = { tokenIn: a(1), tokenOut: a(2), wrappedNative: a(0), maxHops: 4n, intermediates: [],
  v2Sources: [], v3Sources: [], v4Sources: [{ manager: a(10), stateView: a(11), templates: [generic] }] };
const sourcePool = (fee: number): SourcePool => {
  const key = { currency0: a(1), currency1: a(2), ...generic, fee };
  return { id: computeV4PoolId(key), protocol: 2, manager: a(10), token0: a(1), token1: a(2), key, fee,
    queriedTokens: [a(1)], sources: ['transit'], observations: [] };
};
const event = (type: 'light' | 'full', pools: SourcePool[]): PoolSourceEvent => ({ type, chainId: 4663, requestKey: '', collectionId: 1,
  status: 'ready', dispatchReason: 'settled', pools, unresolved: [], candidateVersion: JSON.stringify(pools),
  settled: type === 'full', coverage: 'unknown', sources: [] });
function fixture() {
  const read = vi.fn<DepthBatchReader>(async (_protocol, _source, ids) => [ids.map(() => 100n), ids.map(() => 1)]);
  const discover = vi.fn((r: DiscoveryRequest, options: DiscoveryOptions) => discoverCandidatePools(r, read, options));
  const client = { deployment: { chainId: 4663, revision: 'test' }, discover } as unknown as AggregatorClient;
  const policy = { commonTokens: () => [a(2)], v4TemplatesForPair: () => [generic], templateRevision: 'test' };
  return { client, read, discover, policy };
}
afterEach(async () => { await poolIdentityCache.flush();poolIdentityCache.clearMemory();vi.useRealTimers(); });
describe('two-stage candidate session', () => {
  it.each([false, true])('coalesces new pools after a successful legacy quote without waiting for full; full takes priority (%s)', async (earlyFull) => {
    vi.useFakeTimers();
    const f = fixture(), callbacks = new Map<string, (e: PoolSourceEvent) => void>();
    const r = { ...request, v2Sources: [{ factory: a(20) }] }, hash = `0x${'11'.repeat(32)}` as Hex;
    const initial = sourceFastRoutes(r, event('light', [sourcePool(500)]), {})!;
    const stages = createSourceCandidates({ subscribe(r, cb) { callbacks.set(r.type, cb);return () => {}; } }, () => profile,
      { ...f.policy, poolInitCodeHashes: { [a(20)]: hash } })(
      r, f.client, { current: () => true, needsRecovery: () => false, fastRoutes: Promise.resolve(initial) });
    expect((await stages.next()).value).toBe(initial);
    const next = stages.next();
    callbacks.get('light')!(event('light', [sourcePool(500)]));
    await vi.advanceTimersByTimeAsync(1);
    expect(f.discover).not.toHaveBeenCalled();
    const added = { ...sourcePool(3000), sources: ['subgraph' as const] };
    callbacks.get('light')!(event('light', [sourcePool(500), added]));
    await vi.advanceTimersByTimeAsync(10);
    const newest = { ...sourcePool(10000), sources: ['subgraph' as const] };
    callbacks.get('light')!(event('light', [sourcePool(500), added, newest]));
    if (earlyFull) callbacks.get('full')!(event('full', [sourcePool(500), added, newest]));
    await vi.advanceTimersByTimeAsync(earlyFull ? 1 : 1000);
    const candidates = (await next).value as Candidates;
    expect(candidates.pools.map((p) => p.key.fee)).toEqual(expect.arrayContaining([500, 3000, 10000]));
    expect(f.discover).toHaveBeenCalledOnce();
    if (!earlyFull) callbacks.get('full')!(event('full', [sourcePool(500), added, newest]));
    while (!(await stages.next()).done) { /* Complete the full stage. */ }
    const readCounts = f.read.mock.calls.filter(([protocol]) => protocol === 2).length;
    expect(readCounts).toBe(1);
  });
  it('aborts a pending comparison cadence without publishing an obsolete stage', async () => {
    vi.useFakeTimers();
    const f = fixture(), callbacks = new Map<string, (e: PoolSourceEvent) => void>(), controller = new AbortController();
    const initial = sourceFastRoutes(request, event('light', [sourcePool(500)]), {})!;
    const stages = createSourceCandidates({ subscribe(r, cb) { callbacks.set(r.type, cb);return () => {}; } }, () => profile, f.policy)(
      request, f.client, { current: () => true, needsRecovery: () => false, signal: controller.signal, fastRoutes: Promise.resolve(initial) });
    await stages.next();const next = stages.next();
    callbacks.get('light')!(event('light', [{ ...sourcePool(3000), sources: ['subgraph'] }]));
    await vi.advanceTimersByTimeAsync(1);
    const rejected = expect(next).rejects.toMatchObject({ name: 'AbortError' });controller.abort();await rejected;
    expect(f.discover).not.toHaveBeenCalled();
  });
  it.each([false, true])('reads the verified parent native bridge in the existing batch despite route-budget pruning (reverse=%s)', async (reverse) => {
    const f = fixture(), factory = a(20), hash = `0x${'11'.repeat(32)}` as Hex, wrapped = a(10000);
    f.discover.mockImplementation((r, options) => discoverCandidatePools(r, f.read, { ...options,
      readTogether: (jobs) => Promise.all(jobs.map((job) => f.read(job.protocol, job.source, job.ids))) }));
    const sourceProfile = { ...profile, wrappedNative: wrapped, common: [a(2), ...Array.from({ length: 8 }, (_, i) => a(21 + i)), wrapped] };
    const r = { ...request, tokenIn: reverse ? a(1) : a(2), tokenOut: reverse ? a(2) : a(1), wrappedNative: wrapped,
      v2Sources: [{ factory }], v4Sources: [] };
    const pool = (token0: Address, token1: Address): SourcePool => ({
      id: computeV2PoolAddress(factory, token0, token1, hash).toLowerCase() as Address, protocol: 0, token0, token1,
      queriedTokens: [a(1)], sources: ['pancake'], observations: [{ source: 'pancake', metric: 'usd', value: '1', fetchedAt: Date.now() }],
    });
    const endpoint = pool(a(1), a(3)), dust = pool(a(2), a(3)), bridge = pool(a(3), wrapped);
    const options = { current: () => true }, sourceRequest = makeSourceRequest(r, 4663, options);
    expect(selectSourceGraph(sourceRequest, sourceProfile, [endpoint, dust]).allowed.has([a(3), wrapped].sort().join(':'))).toBe(false);
    f.read.mockImplementation(async (_protocol, _source, ids) => [ids.map((id) => id.toLowerCase() === bridge.id ? 1000n : [endpoint.id, dust.id].includes(id.toLowerCase() as Address) ? 1n : 0n),
      ids.map((id) => [endpoint.id, dust.id, bridge.id].includes(id.toLowerCase() as Address) ? 1 : 0)]);
    const discover = createSourceDiscovery({ ...f.policy, commonTokens: () => sourceProfile.common, poolInitCodeHashes: { [factory]: hash }, v4TemplatesForPair: () => [] });
    await discover(r, f.client, options, sourceProfile, sourceRequest, event('full', [endpoint, dust]));
    expect(f.read).toHaveBeenCalledOnce();
    expect(f.read.mock.calls[0][2].map((id) => id.toLowerCase())).toContain(bridge.id);
    expect(pricePath(pricePoolScope(f.client.deployment), a(3), [wrapped], wrapped)?.map((p) => p.pool.toLowerCase())).toEqual([bridge.id]);
    await discover(r, f.client, options, sourceProfile, sourceRequest, event('full', [endpoint, dust]));
    expect(f.read).toHaveBeenCalledOnce();
  });
  it('compares a newly complete endpoint before unrelated providers settle and reuses its full snapshot', async () => {
    const f = fixture(), callbacks = new Map<string, (e: PoolSourceEvent) => void>();
    const stages = createSourceCandidates({ subscribe(r, cb) { callbacks.set(r.type, cb);return () => {}; } }, () => profile,
      { ...f.policy, poolInitCodeHashes: { [a(20)]: `0x${'11'.repeat(32)}` } })(
      { ...request, v2Sources: [{ factory: a(20) }] }, f.client, { current: () => true, needsRecovery: () => false });
    const improving = stages.next(), pool = { ...sourcePool(3000), sources: ['subgraph' as const] };
    await Promise.resolve();expect(f.discover).not.toHaveBeenCalled();
    callbacks.get('light')!(event('light', [pool]));
    const next = (await improving).value as Candidates;
    expect(next.pools.some((p) => p.key.fee === 3000)).toBe(true);
    const calls = f.read.mock.calls.length;
    const final = stages.next();callbacks.get('full')!(event('full', [pool]));
    let result = await final;while (!result.done) result = await stages.next();
    expect(f.read).toHaveBeenCalledTimes(calls);
  });
  it('cools down invalid Infinity identities but accepts newly supplied complete keys immediately', async () => {
    vi.useFakeTimers();vi.setSystemTime(100000);
    const key = { currency0: a(1), currency1: a(2), hooks: a(0), poolManager: a(40), fee: 500,
      parameters: `0x${'0'.repeat(58)}010000` as Hex };
    const hint: SourcePool = { id: computeInfinityPoolId(key), protocol: 4, manager: a(40), token0: a(1), token1: a(2),
      queriedTokens: [a(1)], sources: ['dexscreener'], observations: [] };
    const r = { ...request, infinitySources: [{ protocol: 4 as const, manager: a(40), templates: [] }] };
    const readInfinityIdentities = vi.fn(async () => [{ valid: false, key, readAt: Date.now(), snapshot: {} }]);
    const client = { deployment: { chainId: 4663, infinitySnapshots: true }, readInfinityIdentities } as unknown as AggregatorClient;
    const reader = createInfinityIdentityReader(), reads = new Map();
    await reader(r, client, [hint], () => true, true, reads);
    await reader(r, client, [hint], () => true, true, reads);
    expect(readInfinityIdentities).toHaveBeenCalledOnce();
    expect(await reader(r, client, [{ ...hint, infinityKey: key }], () => true, true, reads)).toHaveLength(1);
    expect(readInfinityIdentities).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(SWAP_REFRESH_POLICY.routeRediscoveryMs);
    await reader(r, client, [hint], () => true, true, reads);
    expect(readInfinityIdentities).toHaveBeenCalledTimes(2);
  });
  it('does not spend an early comparison on metadata outside the unchanged source graph budget', async () => {
    const f = fixture(), callbacks = new Map<string, (e: PoolSourceEvent) => void>();
    const stages = createSourceCandidates({ subscribe(r, cb) { callbacks.set(r.type, cb);return () => {}; } }, () => profile,
      { ...f.policy, poolInitCodeHashes: { [a(20)]: `0x${'11'.repeat(32)}` } })(
      { ...request, v2Sources: [{ factory: a(20) }] }, f.client, { current: () => true, needsRecovery: () => false });
    const pools = Array.from({ length: 8 }, (_, i) => ({ ...sourcePool(3000 + i), sources: ['subgraph' as const],
      observations: [{ source: 'subgraph' as const, metric: 'usd' as const, value: '100', fetchedAt: Date.now() }] }));
    const early = stages.next();callbacks.get('light')!(event('light', pools));await early;
    const calls = f.discover.mock.calls.length, pending = stages.next();
    const more = [...pools, { ...sourcePool(9990), sources: ['subgraph' as const],
      observations: [{ source: 'subgraph' as const, metric: 'usd' as const, value: '1', fetchedAt: Date.now() }] }];
    callbacks.get('light')!(event('light', more));
    await new Promise((resolve) => setTimeout(resolve, 0));expect(f.discover).toHaveBeenCalledTimes(calls);
    callbacks.get('full')!(event('full', more));
    let result = await pending;while (!result.done) result = await stages.next();
    expect(f.discover).toHaveBeenCalledTimes(calls + 1);
  });
  it('compares pool-list snapshots instead of racing a blind thin-pool quote ahead of local discovery', async () => {
    const f = fixture(), callbacks = new Map<string, (e: PoolSourceEvent) => void>();
    let finish!: () => void, resolved = false;
    f.read.mockImplementationOnce(async (_p, _s, ids) => {
      await new Promise<void>((resolve) => { finish = resolve; });return [ids.map(() => 100n), ids.map(() => 1)];
    });
    const stages = createSourceCandidates({ subscribe(r, cb) { callbacks.set(r.type, cb);return () => {}; } }, () => profile,
      { ...f.policy, poolInitCodeHashes: { [a(20)]: `0x${'11'.repeat(32)}` } })(
      { ...request, v2Sources: [{ factory: a(20) }] }, f.client, { current: () => true });
    const pending = stages.next().then((value) => { resolved = true;return value; });
    await vi.waitFor(() => expect(f.read).toHaveBeenCalled());
    callbacks.get('light')!(event('light', [{ ...sourcePool(3000), sources: ['subgraph'] }]));
    await Promise.resolve();expect(resolved).toBe(false);
    finish();expect((await pending).value).not.toHaveProperty('kind');
    await stages.return(undefined);
  });
  it.each([false, true])('defers a template-only Hook endpoint until route evidence, preserving fallback on failure=%s', async (failure) => {
    const f = fixture(), callbacks = new Map<string, (e: PoolSourceEvent) => void>();
    const hook = { ...generic, hooks: a(77) }, sourceProfile = { ...profile, transit: { endpoint: 'https://example.test/pools/quote' } };
    f.read.mockImplementation(async (protocol, _source, ids) => [ids.map(() => protocol === 0 ? 0n : 100n), ids.map(() => protocol === 0 ? 0 : 1)]);
    const stages = createSourceCandidates({ subscribe(r, cb) { callbacks.set(r.type, cb);return () => {}; } }, () => sourceProfile,
      { ...f.policy, poolInitCodeHashes: { [a(20)]: `0x${'11'.repeat(32)}` }, v4TemplatesForPair: () => [hook] })(
      { ...request, v2Sources: [{ factory: a(20) }], v4Sources: [{ ...request.v4Sources[0], templates: [hook] }] },
      f.client, { current: () => true });
    let resolved = false;
    const pending = stages.next().then((value) => { resolved = true;return value; });
    await vi.waitFor(() => expect(f.discover).toHaveBeenCalledOnce());
    await new Promise((resolve) => setTimeout(resolve, 0));expect(resolved).toBe(false);
    const ready = event(failure ? 'full' : 'light', failure ? [] : [sourcePool(3000)]);
    ready.sources = [{ source: 'transit', status: failure ? 'error' : 'ready', pages: 1, pools: failure ? 0 : 1, coverage: 'partial' }];
    callbacks.get(ready.type)!(ready);
    const value = (await pending).value;
    expect(failure ? (value as Candidates).pools.some((p) => p.key.hooks === a(77)) : 'kind' in value!).toBe(true);
    await stages.return(undefined);
  });
  it.each([false, true])('keeps an endpoint-parent pool when pair-scoped sources tag unrelated common pools (reverse=%s)', async (reverse) => {
    const f = fixture(), factory = a(20), hash = `0x${'11'.repeat(32)}` as Hex;
    const r = { ...request, tokenIn: reverse ? a(2) : a(1), tokenOut: reverse ? a(1) : a(2),
      v2Sources: [{ factory }], v4Sources: [] };
    const pool = (token0: Address, token1: Address, liquidity?: string): SourcePool => ({
      id: computeV2PoolAddress(factory, token0, token1, hash).toLowerCase() as Address, protocol: 0, token0, token1,
      queriedTokens: [a(1), a(2)], sources: ['pancake'], observations: liquidity === undefined ? []
        : [{ source: 'pancake', metric: 'usd', value: liquidity, fetchedAt: Date.now() }],
    });
    const endpoint = pool(a(1), a(3), '1');
    const unrelated = Array.from({ length: 12 }, (_, i) => pool(a(2), a(100 + i), '1000000'));
    const discover = createSourceDiscovery({ ...f.policy, poolInitCodeHashes: { [factory]: hash }, v4TemplatesForPair: () => [] });
    const options = { current: () => true };
    await discover(r, f.client, options, profile, makeSourceRequest(r, 4663, options), event('full', [...unrelated, endpoint]));
    expect(f.discover.mock.calls[0][1].knownAddressPools?.some((p) => p.pool === endpoint.id)).toBe(true);
    expect(f.discover.mock.calls[0][1].pairAllowed?.(a(2), a(3))).toBe(true);
  });
  it.each(['wrong-address', 'unsupported-manager', 'unknown-protocol'] as const)(
    'keeps a verified non-template V3 pool when high-TVL %s hints fill the source budget', async (kind) => {
      const f = fixture(), factory = a(21), hash = `0x${'11'.repeat(32)}` as Hex;
      const r = { ...request, v3Sources: [{ factory, feeTiers: [500] }], v4Sources: [] };
      const verified: SourcePool = { id: computeV3PoolAddress(factory, a(1), a(2), 777, hash).toLowerCase() as Address,
        protocol: 1, fee: 777, token0: a(1), token1: a(2), queriedTokens: [a(1)], sources: ['subgraph'],
        observations: [{ source: 'subgraph', metric: 'usd', value: '1', fetchedAt: Date.now() }] };
      const noise: SourcePool[] = Array.from({ length: 8 }, (_, i) => {
        const key = { currency0: a(1), currency1: a(2), ...generic, fee: 100 + i };
        return { ...verified, id: kind === 'unsupported-manager' ? computeV4PoolId(key) : a(100 + i),
          protocol: kind === 'unsupported-manager' ? 2 : kind === 'unknown-protocol' ? undefined : 1,
          ...(kind === 'unsupported-manager' ? { manager: a(90), key } : {}), fee: 100 + i,
          observations: [{ source: 'subgraph', metric: 'usd', value: '1000000', fetchedAt: Date.now() }] };
      });
      const call = vi.fn(async () => { throw new Error('optional identity RPC unavailable'); });
      const client = { ...f.client, rpc: { call } } as unknown as AggregatorClient, options = { current: () => true };
      const candidates = await createSourceDiscovery({ ...f.policy, poolInitCodeHashes: { [factory]: hash }, v4TemplatesForPair: () => [] })(
        r, client, options, profile, makeSourceRequest(r, 4663, options), event('full', [...noise, verified]));
      expect(f.discover.mock.calls[0][1].knownAddressPools).toContainEqual(expect.objectContaining({ pool: verified.id }));
      expect(candidates.pools).toContainEqual(expect.objectContaining({ pool: verified.id, key: expect.objectContaining({ fee: 777 }) }));
      if (kind === 'unknown-protocol') expect(call).toHaveBeenCalled();
    });
  it('retains unknown identity probes alongside a full pair of verified pools', async () => {
    const f = fixture(), factory = a(21), hash = `0x${'11'.repeat(32)}` as Hex;
    const r = { ...request, v3Sources: [{ factory, feeTiers: [500] }], v4Sources: [] };
    const pools: SourcePool[] = Array.from({ length: 8 }, (_, i) => ({
      id: computeV3PoolAddress(factory, a(1), a(2), 700 + i, hash).toLowerCase() as Address,
      protocol: 1, fee: 700 + i, token0: a(1), token1: a(2), queriedTokens: [a(1)], sources: ['subgraph'],
      observations: [{ source: 'subgraph', metric: 'usd', value: '100', fetchedAt: Date.now() }],
    }));
    const unknown: SourcePool = { ...pools[0], id: a(99), protocol: undefined, fee: undefined, observations: [] };
    const call = vi.fn(async () => { throw new Error('optional identity RPC unavailable'); });
    const client = { ...f.client, rpc: { call } } as unknown as AggregatorClient, options = { current: () => true };
    const prepared = await createSourceDiscovery({ ...f.policy, poolInitCodeHashes: { [factory]: hash }, v4TemplatesForPair: () => [] }).prepare(
      r, client, options, profile, makeSourceRequest(r, 4663, options), event('full', [...pools, unknown]));
    expect(prepared.chosen).toHaveLength(8);
    expect(prepared.chosen).toContainEqual(unknown);
    expect(prepared.known.length).toBeGreaterThan(0);
    expect(call).toHaveBeenCalled();
  });
  it.each(['pool-id', 'currencies'] as const)('rejects high-TVL V4 keys with mismatched %s before they can evict a complete pool', async (kind) => {
    const f = fixture(), verified: SourcePool = { ...sourcePool(777), observations: [
      { source: 'subgraph', metric: 'usd', value: '1', fetchedAt: Date.now() }] };
    const noise = Array.from({ length: 8 }, (_, i): SourcePool => {
      const p = sourcePool(100 + i);
      return { ...p, ...(kind === 'pool-id' ? { key: { ...p.key!, tickSpacing: 60 } } : { token1: a(3) }),
        observations: [{ source: 'subgraph', metric: 'usd', value: '1000000', fetchedAt: Date.now() }] };
    });
    const options = { current: () => true }, sourceRequest = makeSourceRequest(request, 4663, options);
    const discover = createSourceDiscovery(f.policy), full = event('full', [...noise, verified]);
    const prepared = await discover.prepare(request, f.client, options, profile, sourceRequest, full);
    expect(prepared.graph.pools).toEqual([verified]);
    expect(prepared.known).toContainEqual(expect.objectContaining({ key: verified.key }));
    const candidates = await discover(request, f.client, options, profile, sourceRequest, full, Promise.resolve(prepared));
    expect(candidates.pools).toContainEqual(expect.objectContaining({ key: verified.key }));
    expect(f.read.mock.calls.flatMap((call) => call[2]).some((id) => noise.some((p) => p.id === id))).toBe(false);
  });
  it('keeps a verified parent/common bridge with an advertised V3 fee outside local templates', async () => {
    const f = fixture(), factory = a(20), factory3 = a(21), hash = `0x${'11'.repeat(32)}` as Hex;
    const r = { ...request, v2Sources: [{ factory }], v3Sources: [{ factory: factory3, feeTiers: [500] }], v4Sources: [] };
    const v2 = (token0: Address, token1: Address): SourcePool => ({ protocol: 0,
      id: computeV2PoolAddress(factory, token0, token1, hash).toLowerCase() as Address, token0, token1,
      queriedTokens: [a(1), a(2)], sources: ['pancake'], observations: [] });
    const bridge: SourcePool = { ...v2(a(3), a(4)), protocol: 1, fee: 777,
      id: computeV3PoolAddress(factory3, a(3), a(4), 777, hash).toLowerCase() as Address };
    const p = { ...profile, common: [a(2), a(4)] }, options = { current: () => true };
    await createSourceDiscovery({ ...f.policy, poolInitCodeHashes: { [factory]: hash, [factory3]: hash }, v4TemplatesForPair: () => [] })(
      r, f.client, options, p, makeSourceRequest(r, 4663, options), event('full', [v2(a(1), a(3)), bridge, v2(a(2), a(4))]));
    expect(f.discover.mock.calls[0][1].knownAddressPools).toContainEqual(expect.objectContaining({ pool: bridge.id, key: expect.objectContaining({ fee: 777 }) }));
  });
  it.each([false, true])('discovers a parent bridge through a common token before speculative shorter paths consume the graph budget (reverse=%s)', async (reverse) => {
    const f = fixture(), factory = a(20), hash = `0x${'11'.repeat(32)}` as Hex;
    const common = [a(2), a(3), a(4), a(5), a(6), a(7)], parent = a(90);
    const pool = (x: Address, y: Address) => computeV2PoolAddress(factory, x, y, hash).toLowerCase() as Address;
    // Only the endpoint/parent pool is advertised. The other two real pools
    // must be found by the existing configured-factory probes.
    const live = new Set([pool(a(1), parent), pool(parent, a(7)), pool(a(7), a(2))]);
    f.read.mockImplementation(async (_protocol, _source, ids) => [ids.map((id) => live.has(id.toLowerCase() as Address) ? 100n : 0n),
      ids.map((id) => live.has(id.toLowerCase() as Address) ? 1 : 0)]);
    const r = { ...request, tokenIn: reverse ? a(1) : a(2), tokenOut: reverse ? a(2) : a(1), wrappedNative: a(7),
      v2Sources: [{ factory }], v4Sources: [] };
    const endpoint: SourcePool = { id: pool(a(1), parent), protocol: 0, token0: a(1), token1: parent,
      queriedTokens: [a(1)], sources: ['dexscreener'], observations: [] };
    const p = { ...profile, common, wrappedNative: a(7) }, options = { current: () => true };
    const candidates = await createSourceDiscovery({ ...f.policy, commonTokens: () => common,
      poolInitCodeHashes: { [factory]: hash }, v4TemplatesForPair: () => [] })(
      r, f.client, options, p, makeSourceRequest(r, 4663, options), event('full', [endpoint]));
    expect(f.discover.mock.calls[0][1].pairAllowed?.(parent, a(7))).toBe(true);
    expect(candidates.hasRoute).toBe(true);
    expect(new Set(candidates.pools.map((p) => p.pool.toLowerCase()))).toEqual(live);
  });
  it.each([false, true])('resolves a custom Infinity endpoint after an ordinary quote, sharing the identity read with full (racing full=%s)', async (racingFull) => {
    const f = fixture(), callbacks = new Map<string, (e: PoolSourceEvent) => void>();
    const key = { currency0: a(1), currency1: a(2), hooks: a(77), poolManager: a(40), fee: 0x800000,
      parameters: `0x${'0'.repeat(58)}010000` as Hex };
    const hint: SourcePool = { id: computeInfinityPoolId(key), protocol: 4, manager: a(40), token0: a(1), token1: a(2),
      queriedTokens: [a(1)], sources: ['geckoterminal'], observations: [] };
    let finish!: () => void;
    const readInfinityIdentities = vi.fn(async () => {
      if (racingFull) await new Promise<void>((resolve) => { finish = resolve; });
      return [{ valid: true, key, readAt: Date.now(), snapshot: {
        state: 1, depth: 1000n, reserve0: 0n, reserve1: 0n, sqrtPriceX96: 1n << 96n, tick: 0, lpFee: 500, protocolFee: 0,
      } }];
    });
    const client = { ...f.client, deployment: { ...f.client.deployment, infinitySnapshots: true }, readInfinityIdentities } as unknown as AggregatorClient;
    const r = { ...request, infinitySources: [{ protocol: 4 as const, manager: a(40), templates: [] }] };
    const subscribe: PoolSourceService['subscribe'] = (r, cb) => { callbacks.set(r.type, cb);return () => {}; };
    const stages = createSourceCandidates({ subscribe }, () => profile, f.policy)(r, client, {
      current: () => true, needsRecovery: () => false,
    });
    const first = stages.next();callbacks.get('light')!(event('light', [sourcePool(500)]));
    expect((await first).value).toMatchObject({ kind: 'known-pools' });
    const improved = stages.next();callbacks.get('light')!(event('light', [sourcePool(500), hint]));
    if (racingFull) {
      await vi.waitFor(() => expect(readInfinityIdentities).toHaveBeenCalledOnce(), { timeout: 2000 });
      callbacks.get('full')!(event('full', [sourcePool(500), hint]));finish();
    }
    const candidate = (await improved).value as Candidates;
    expect(candidate.pools.some((p) => p.infinityKey?.hooks === a(77))).toBe(true);
    expect(readInfinityIdentities).toHaveBeenCalledExactlyOnceWith([{ protocol: 4, manager: a(40), id: hint.id }], expect.any(Function));
    if (!racingFull) callbacks.get('full')!(event('full', [sourcePool(500), hint]));
    while (!(await stages.next()).done) { /* Drain the final comparison. */ }
    expect(readInfinityIdentities).toHaveBeenCalledOnce();
  });
  it('publishes completed local candidates before full even when a fast pool already returned a usable quote', async () => {
    const f = fixture(), callbacks = new Map<string, (e: PoolSourceEvent) => void>();
    let finish!: () => void, needsRecovery = true;
    f.read.mockImplementationOnce(async (_p, _s, ids) => {
      await new Promise<void>((resolve) => { finish = resolve; });return [ids.map(() => 100n), ids.map(() => 1)];
    });
    const subscribe: PoolSourceService['subscribe'] = (r, cb) => { callbacks.set(r.type, cb);return () => {}; };
    const stages = createSourceCandidates({ subscribe }, () => profile, { ...f.policy, poolInitCodeHashes: { [a(20)]: `0x${'11'.repeat(32)}` as Hex } })(
      { ...request, v2Sources: [{ factory: a(20) }] }, f.client, { current: () => true, needsRecovery: () => needsRecovery });
    const first = stages.next();await vi.waitFor(() => expect(f.read).toHaveBeenCalled());
    callbacks.get('light')!(event('light', [sourcePool(3000)]));
    expect((await first).value).toMatchObject({ kind: 'known-pools' });needsRecovery = false;
    const local = stages.next();finish();
    expect(((await local).value as Candidates).pools.some((p) => p.key.fee === 500)).toBe(true);
    await stages.return(undefined);expect(f.discover).toHaveBeenCalledOnce();
  });
  it('retains classifier-supplied Infinity identities with checksummed currencies without requiring HTTP hints', async () => {
    const f = fixture();f.client.deployment.infinitySnapshots = true;
    const manager = a(40), currency0 = '0x00000000000000000000000000000000000000AB' as Address;
    const infinityKey = { currency0: a(2), currency1: currency0, hooks: a(77), poolManager: manager, fee: 0,
      parameters: `0x${'0'.repeat(58)}c80080` as Hex };
    const r = { ...request, tokenIn: currency0.toLowerCase() as Address, v4Sources: [], infinitySources: [{ protocol: 4 as const, manager, templates: [] }] };
    const seed = { protocol: 4, source: manager, pool: a(0), reader: a(0), sourceIndex: 0n, infinityKey,
      key: { currency0: a(2), currency1: currency0, fee: 0, tickSpacing: 200, hooks: a(77) } };
    const options = { current: () => true, discoveryPools: [seed] };
    const discovery = createSourceDiscovery({ ...f.policy, v4TemplatesForPair: () => [] });
    const result = await discovery(r, f.client, options, { ...profile, infinitySources: r.infinitySources }, makeSourceRequest(r, 4663, options), event('full', []));
    expect(result.hasRoute).toBe(true);expect(result.pools).toHaveLength(1);
    expect(result.pools[0].infinityKey?.currency1).toBe(currency0.toLowerCase());
    expect(computeInfinityPoolId(result.pools[0].infinityKey!)).toBe(computeInfinityPoolId(infinityKey));
  });
  it('rechecks a cached absent template immediately when a source advertises that exact pool', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });vi.setSystemTime(200000);
    const f = fixture(), discover = createSourceDiscovery(f.policy), options = { current: () => true };
    const sourceRequest = makeSourceRequest(request, 4663, options);
    f.read.mockResolvedValueOnce([[0n], [0]]);
    const empty = await discover(request, f.client, options, profile, sourceRequest);
    expect(empty.pools).toHaveLength(0);
    const fresh = await discover(request, f.client, options, profile, sourceRequest, event('full', [sourcePool(500)]));
    expect(fresh.pools).toHaveLength(1);expect(f.read).toHaveBeenCalledTimes(2);
  });
  it('admits complete Infinity hook keys from any source only after manager, hash and currencies match', () => {
    const infinityKey = { currency0: a(1), currency1: a(2), hooks: a(77), poolManager: a(40), fee: 0x800000,
      parameters: `0x${'0'.repeat(58)}010000` as Hex };
    const r = { ...request, infinitySources: [{ protocol: 4 as const, manager: a(40), templates: [] }] };
    const p: SourcePool = { ...sourcePool(500), protocol: 4, manager: a(40), id: computeInfinityPoolId(infinityKey), infinityKey, sources: ['subgraph'], key: undefined };
    expect(sourceFastRoutes(r, event('light', [p]), {})?.pools[0]).toMatchObject({ protocol: 4, infinityKey });
    for (const bad of [{ ...p, manager: a(41) }, { ...p, id: sourcePool(500).id }, { ...p, token1: a(3) }, { ...p, infinityKey: undefined }]) {
      expect(sourceFastRoutes(r, event('light', [bad]), {})).toBeUndefined();
    }
  });
  it('reads missing V4 identity and known full-stage pool snapshots once, then reuses them without changing coverage', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });vi.setSystemTime(10000);
    const f = fixture(), known = sourcePool(100), missing = { ...sourcePool(3000), key: undefined };
    const snapshot = { depth: 100n, state: 1, sqrtPriceX96: 1n << 96n, tick: 0, protocolFee: 0, lpFee: 3000 };
    const readPoolsWithIdentity = vi.fn(async (queries: readonly PoolIdentityQuery[], jobs: readonly DepthReadJob[]) => {
      expect(queries).toHaveLength(1);expect(queries[0].id).toBe(missing.id);
      expect(jobs.flatMap((j) => j.ids)).toEqual([known.id]);
      return { identities: [{ valid: true, source: a(10), key: sourcePool(3000).key!, snapshot, readAt: Date.now() }],
        depths: jobs.map((j) => [j.ids.map(() => 100n), j.ids.map(() => 1), j.ids.map(() => snapshot)] as const) };
    });
    const client = { ...f.client, deployment: { ...f.client.deployment, identitySnapshots: true }, readPoolsWithIdentity } as unknown as AggregatorClient;
    const discover = createSourceDiscovery({ ...f.policy, v4PositionManagers: { [a(10)]: a(20) } });
    const options = { current: () => true }, sourceRequest = makeSourceRequest(request, 4663, options);
    await discover(request, client, options, profile, sourceRequest, event('light', [sourcePool(500)]));
    expect(f.read).toHaveBeenCalledOnce();
    const full = event('full', [known, missing]);
    const prepared = discover.prepare(request, client, options, profile, sourceRequest, full);
    await prepared;
    const result = await discover(request, client, options, profile, sourceRequest, full, prepared);
    expect(readPoolsWithIdentity).toHaveBeenCalledOnce();expect(f.read).toHaveBeenCalledOnce();
    expect(result.pools.map((p) => p.key.fee).sort((a, b) => a - b)).toEqual([100, 500, 3000]);
    // Immutable keys persist; state expires under the original TTL, with no new identity getter.
    vi.setSystemTime(10000 + getQuoteCacheSoftTtlMs(4663) + 1);
    await discover(request, client, options, profile, sourceRequest, full);
    expect(readPoolsWithIdentity).toHaveBeenCalledOnce();expect(f.read).toHaveBeenCalledTimes(2);
  });
  it('prepares full identities during the light quote, with no extra read or lost pool', async () => {
    const f = fixture(), callbacks = new Map<string, (e: PoolSourceEvent) => void>();
    const key = sourcePool(3000).key!;
    const call = vi.fn(async () => ({ data: encodeFunctionResult({ abi: MULTICALL3_READ_ABI, functionName: 'aggregate3', result: [{
      success: true, returnData: encodeFunctionResult({ abi: parseAbi(['function poolKeys(bytes25) view returns(address,address,uint24,int24,address)']),
        functionName: 'poolKeys', result: [key.currency0, key.currency1, key.fee, key.tickSpacing, key.hooks] }),
    }] }) }));
    const client = { ...f.client, rpc: { call } } as unknown as AggregatorClient;
    const policy = { ...f.policy, v4PositionManagers: { [a(10)]: a(20) } };
    const subscribe: PoolSourceService['subscribe'] = (r, cb) => { callbacks.set(r.type, cb);return () => {}; };
    const stages = createSourceCandidates({ subscribe }, () => profile, policy)(request, client, { current: () => true });
    const first = stages.next();callbacks.get('light')!(event('light', [sourcePool(500)]));await first;
    const full = event('full', [sourcePool(500), { ...sourcePool(3000), key: undefined }]);
    callbacks.get('full')!(full);
    // The caller has not asked for next() yet: its light quote is still in flight.
    await vi.waitFor(() => expect(call).toHaveBeenCalledOnce());
    expect(f.read).not.toHaveBeenCalled();
    const result = (await stages.next()).value as Candidates;
    expect(result.pools.map((p) => p.key.fee).sort()).toEqual([3000, 500]);
    expect(call).toHaveBeenCalledOnce();expect(f.read).toHaveBeenCalledOnce();
    expect(f.read.mock.calls[0][2]).toEqual([sourcePool(500).id, sourcePool(3000).id]);
    expect((await stages.next()).done).toBe(true);
    const control = fixture();
    const serial = await createSourceDiscovery(policy)(request, { ...control.client, rpc: { call } } as unknown as AggregatorClient,
      { current: () => true }, profile, makeSourceRequest(request, 4663, { current: () => true }), full);
    expect(result).toEqual(serial);
  });
  it('does not speculate full identity RPCs for first-only selection quotes', async () => {
    const f = fixture(), call = vi.fn(), callbacks = new Map<string, (e: PoolSourceEvent) => void>();
    const subscribe: PoolSourceService['subscribe'] = (r, cb) => { callbacks.set(r.type, cb);return () => {}; };
    const stages = createSourceCandidates({ subscribe }, () => profile, { ...f.policy, v4PositionManagers: { [a(10)]: a(20) } })(
      request, { ...f.client, rpc: { call } } as unknown as AggregatorClient, { current: () => true, prepareFull: false });
    const first = stages.next();callbacks.get('light')!(event('light', [sourcePool(500)]));await first;
    callbacks.get('full')!(event('full', [{ ...sourcePool(3000), key: undefined }]));
    await stages.return(undefined);
    expect(call).not.toHaveBeenCalled();expect(f.read).not.toHaveBeenCalled();
  });
  it('observes cancellation of prepared identities without scheduling a late depth read', async () => {
    const f = fixture(), callbacks = new Map<string, (e: PoolSourceEvent) => void>();
    let finish!: () => void;
    const call = vi.fn(async () => { await new Promise<void>((resolve) => { finish = resolve; });throw new Error('late RPC failure'); });
    const subscribe: PoolSourceService['subscribe'] = (r, cb) => { callbacks.set(r.type, cb);return () => {}; };
    const stages = createSourceCandidates({ subscribe }, () => profile, { ...f.policy, v4PositionManagers: { [a(10)]: a(20) } })(
      request, { ...f.client, rpc: { call } } as unknown as AggregatorClient, { current: () => true });
    const first = stages.next();callbacks.get('light')!(event('light', [sourcePool(500)]));await first;
    callbacks.get('full')!(event('full', [{ ...sourcePool(3000), key: undefined }]));
    await vi.waitFor(() => expect(call).toHaveBeenCalledOnce());
    await stages.return(undefined);finish();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(f.read).not.toHaveBeenCalled();expect(call).toHaveBeenCalledOnce();
  });
  it('overlaps independent V2/V3 and V4 identity batches without increasing RPCs', async () => {
    const f = fixture(), finish: (() => void)[] = [];
    const call = vi.fn(async () => {
      await new Promise<void>((resolve) => { finish.push(resolve); });
      return { data: encodeFunctionResult({ abi: MULTICALL3_READ_ABI, functionName: 'aggregate3',
        result: Array.from({ length: 3 }, () => ({ success: false, returnData: '0x' as Hex })) }) };
    });
    const client = { ...f.client, rpc: { call } } as unknown as AggregatorClient;
    const discover = createSourceDiscovery({ ...f.policy, v4PositionManagers: { [a(10)]: a(20) }, poolInitCodeHashes: { [a(20)]: `0x${'11'.repeat(32)}` } });
    const r = { ...request, v2Sources: [{ factory: a(20) }] }, options = { current: () => true };
    const full = event('full', [{ ...sourcePool(3000), key: undefined },
      { ...sourcePool(500), protocol: 0, id: a(99), key: undefined, sources: ['dexscreener'] }]);
    const sourceRequest = makeSourceRequest(r, 4663, options);
    const prepared = discover.prepare(r, client, options, profile, sourceRequest, full);
    await vi.waitFor(() => expect(call).toHaveBeenCalledTimes(2));
    expect(f.read).not.toHaveBeenCalled();finish.forEach((done) => done());await prepared;
    await discover(r, client, options, profile, sourceRequest, full, prepared);
    expect(call).toHaveBeenCalledTimes(2);
  });
  it('resolves deferred identities at full even when source metadata has not changed', async () => {
    const f = fixture(), callbacks = new Map<string, (e: PoolSourceEvent) => void>();
    const call = vi.fn(async () => ({ data: encodeFunctionResult({ abi: MULTICALL3_READ_ABI, functionName: 'aggregate3',
      result: Array.from({ length: 3 }, () => ({ success: false, returnData: '0x' as Hex })) }) }));
    const client = { ...f.client, rpc: { call } } as unknown as AggregatorClient;
    const subscribe: PoolSourceService['subscribe'] = (r, cb) => { callbacks.set(r.type, cb);return () => {}; };
    const unknown: SourcePool = { ...sourcePool(500), protocol: 0, id: a(99), key: undefined, sources: ['dexscreener'] };
    const stages = createSourceCandidates({ subscribe }, () => profile,
      { ...f.policy, poolInitCodeHashes: { [a(20)]: `0x${'11'.repeat(32)}` } })(
      { ...request, v2Sources: [{ factory: a(20) }] }, client, { current: () => true });
    const local = await stages.next();expect(local.done).toBe(false);
    const light = stages.next();callbacks.get('light')!(event('light', [sourcePool(500), unknown]));
    expect((await light).value).toMatchObject({ kind: 'known-pools' });
    expect(f.discover).toHaveBeenCalledOnce();
    expect(call).not.toHaveBeenCalled();
    callbacks.get('full')!(event('full', [sourcePool(500), unknown]));
    await stages.next();
    expect(call).toHaveBeenCalledOnce();
    await stages.return(undefined);
  });
  it.each([[false, false], [false, true], [true, true]])('quotes complete subgraph identities before depth and retains full additions (failed: %s, added: %s)', async (failed, added) => {
    const f = fixture(), callbacks = new Map<string, (e: PoolSourceEvent) => void>();
    let needsQuote = true, finish!: () => void;
    f.read.mockImplementationOnce(async (_p, _s, ids) => {
      await new Promise<void>((resolve) => { finish = resolve; });return [ids.map(() => 100n), ids.map(() => 1)];
    });
    const configured = { ...profile, transit: { endpoint: 'https://pool.test/pools/quote' }, tokenDecimals: { [a(1)]: 18, [a(2)]: 18 } };
    const subscribe: PoolSourceService['subscribe'] = (r, cb) => { callbacks.set(r.type, cb);return () => {}; };
    const stages = createSourceCandidates({ subscribe }, () => configured, f.policy)(request, f.client, {
      current: () => true, needsRecovery: () => needsQuote,
    });
    const first = stages.next();
    callbacks.get('light')!(event('light', [{ ...sourcePool(500), sources: ['subgraph'] }]));
    expect((await first).value).toMatchObject({ kind: 'known-pools', pools: [{ key: sourcePool(500).key }] });
    expect(f.read).not.toHaveBeenCalled();needsQuote = failed;
    const next = stages.next();
    const fullPools = added ? [sourcePool(500), sourcePool(3000)] : [sourcePool(500)];
    callbacks.get('full')!(event('full', fullPools));
    await vi.waitFor(() => expect(f.read).toHaveBeenCalledOnce());finish();
    const received = [];let row = await next;
    while (!row.done) { received.push(row.value);row = await stages.next(); }
    const last = received[received.length - 1] as Candidates;
    expect(last.pools.map((p) => p.key.fee).sort()).toEqual(fullPools.map((p) => p.fee).sort());
    expect(last.discoveryComplete).toBe(true);
  });
  it.each([false, true])('quotes exact API pools before discovery, and falls back on quote failure (%s)', async (failed) => {
    const f = fixture(), callbacks = new Map<string, (e: PoolSourceEvent) => void>();
    let needsQuote = true;
    const configured = { ...profile, transit: { endpoint: 'https://pool.test/pools/quote' }, tokenDecimals: { [a(1)]: 18, [a(2)]: 18 } };
    const subscribe: PoolSourceService['subscribe'] = (r, cb) => { callbacks.set(r.type, cb);return () => {}; };
    const stages = createSourceCandidates({ subscribe }, () => configured, f.policy)(request, f.client, {
      current: () => true, needsRecovery: () => needsQuote,
    });
    const first = stages.next();callbacks.get('light')!(event('light', [sourcePool(500)]));
    expect((await first).value).toMatchObject({ kind: 'known-pools', pools: [{ key: sourcePool(500).key }] });
    expect(f.discover).not.toHaveBeenCalled();
    needsQuote = failed;
    const next = stages.next();
    if (!failed) callbacks.get('full')!(event('full', [sourcePool(500)]));
    expect((await next).value?.pools).toHaveLength(1);expect(f.discover).toHaveBeenCalledOnce();
    await stages.return(undefined);
  });
  it('does not fabricate incomplete/foreign V4 identities for the fast path', () => {
    const good = sourcePool(500);
    for (const bad of [{ ...good, key: undefined }, { ...good, manager: a(999) },
      { ...good, id: sourcePool(3000).id }, { ...good, token0: a(88) }]) {
      expect(sourceFastRoutes(request, event('light', [bad]), {})).toBeUndefined();
    }
    const first = { ...request, tokenIn: a(7) };
    const boundary = { enabled: true, internalMarket: true, tokenIn: a(7), tokenOut: a(1), adapter: a(55), data: '0xab' as const,
      pool: { protocol: 0, source: a(0), sourceIndex: 0n, reader: a(0), pool: a(0), key: good.key! } };
    expect(sourceFastRoutes(first, event('light', [good]), {}, { first: boundary })).toMatchObject({ tokenIn: a(7), first: boundary, maxHops: 4n });
  });
  it('reuses positive V4 identity before HTTP, but refreshes its state instead of reusing depth', async () => {
    const f = fixture(), options = { current: () => true }, sourceRequest = makeSourceRequest(request, 4663, options);
    await createSourceDiscovery(f.policy)(request, f.client, options, profile, sourceRequest, event('full', [sourcePool(700)]));
    f.read.mockClear();
    const cold = await createSourceDiscovery(f.policy)(request, f.client, options, profile, sourceRequest);
    expect(cold.pools.some((p) => p.key.fee === 700)).toBe(true);
    expect(f.read.mock.calls.flatMap((call) => call[2])).toContain(sourcePool(700).id);
  });
  it('merges classifier-confirmed pools into light, deduplicates full, and still reads chain state', async () => {
    const f = fixture(), discover = createSourceDiscovery(f.policy), known = sourcePool(3000);
    const pool = { protocol: 2, source: a(10), reader: a(11), sourceIndex: 0n, pool: a(0), key: known.key! };
    const options = { current: () => true, discoveryPools: [pool] }, sourceRequest = makeSourceRequest(request, 4663, options);
    const conflicting = { ...known, protocol: undefined, key: undefined, token0: a(99) };
    const light = await discover(request, f.client, options, profile, sourceRequest, event('light', [sourcePool(500), conflicting]));
    expect(light.pools.map((p) => p.key.fee)).toContain(3000);
    expect(f.read.mock.calls.flatMap((call) => call[2])).toContain(known.id);
    const calls = f.read.mock.calls.length;
    const full = await discover(request, f.client, options, profile, sourceRequest, event('full', [sourcePool(500), known]));
    expect(full.pools.filter((p) => p.key.fee === 3000)).toHaveLength(1);
    expect(f.read).toHaveBeenCalledTimes(calls);
    expect(full.last.enabled).toBe(false);
  });
  it('does not admit a seed from a manager outside the configured deployment', async () => {
    const f = fixture(), discover = createSourceDiscovery(f.policy);
    const options = { current: () => true, discoveryPools: [{ protocol: 2, source: a(999), reader: a(11), pool: a(0), sourceIndex: 0n, key: sourcePool(3000).key! }] };
    const c = await discover(request, f.client, options, profile, makeSourceRequest(request, 4663, options), event('light', [sourcePool(500)]));
    expect(c.pools.every((p) => p.source.toLowerCase() === a(10))).toBe(true);
  });
  it('keeps the HTTP full subscription after the seed stops, without reading full pools until requested', async () => {
    const f = fixture(), callbacks = new Map<string, (e: PoolSourceEvent) => void>(), stops = new Map<string, ReturnType<typeof vi.fn>>();
    const subscribe: PoolSourceService['subscribe'] = (r, cb) => { callbacks.set(r.type, cb);const stop = vi.fn();stops.set(r.type, stop);return stop; };
    const lease = new AbortController();
    const stages = createSourceCandidates({ subscribe }, () => profile, f.policy)(request, f.client, { current: () => true, sourceLease: lease.signal });
    const first = stages.next();callbacks.get('light')!(event('light', [sourcePool(500)]));await first;
    await stages.return(undefined);
    expect(stops.get('light')).toHaveBeenCalledOnce();expect(stops.get('full')).not.toHaveBeenCalled();
    expect(f.read).not.toHaveBeenCalled();lease.abort();expect(stops.get('full')).toHaveBeenCalledOnce();
  });
  it('requests only full when a fresh cached-route quote already provides the fast result', async () => {
    const f = fixture();const subscribe = vi.fn<PoolSourceService['subscribe']>((r, cb) => { cb(event(r.type, [sourcePool(500)]));return () => {}; });
    const candidates = createSourceCandidates({ subscribe }, () => profile, f.policy)(request, f.client, {
      current: () => true, fullOnly: true });
    expect((await candidates.next()).value?.pools).toHaveLength(1);expect((await candidates.next()).done).toBe(true);
    expect(subscribe).toHaveBeenCalledOnce();expect(subscribe.mock.calls[0][0].type).toBe('full');
  });
  it('reuses fresh state, reads only added pools, and rereads after the chain state TTL', async () => {
    vi.useFakeTimers();vi.setSystemTime(100000);
    const f = fixture(), discover = createSourceDiscovery(f.policy), options = { current: () => true };
    const sourceRequest = makeSourceRequest(request, 4663, options), first = sourcePool(500), second = sourcePool(3000);
    const light = await discover(request, f.client, options, profile, sourceRequest, event('light', [first]));
    expect(light.pools).toHaveLength(1);expect(f.read).toHaveBeenCalledTimes(1);
    const full = await discover(request, f.client, options, profile, sourceRequest, event('full', [first, second]));
    expect(full.pools).toHaveLength(2);expect(f.read).toHaveBeenCalledTimes(2);
    expect(f.read.mock.calls[1][2]).toEqual([second.id]);
    await discover(request, f.client, options, profile, sourceRequest, event('full', [first, second]));
    expect(f.read).toHaveBeenCalledTimes(2);
    vi.setSystemTime(100000 + getQuoteCacheSoftTtlMs(4663) + 1);
    await discover(request, f.client, options, profile, sourceRequest, event('full', [first, second]));
    expect(f.read).toHaveBeenCalledTimes(3);expect(f.read.mock.calls[2][2]).toHaveLength(2);
  });
  it('serializes concurrent stages instead of duplicating pending reads', async () => {
    const f = fixture(), discovery = createSourceDiscovery(f.policy), options = { current: () => true };
    let resolve!: () => void;
    f.read.mockImplementationOnce(async (_p, _s, ids) => { await new Promise<void>((done) => { resolve = done; });return [ids.map(() => 100n), ids.map(() => 1)]; });
    const args = [request, f.client, options, profile, makeSourceRequest(request, 4663, options)] as const;
    const one = discovery(...args, event('light', [sourcePool(500)]));
    const two = discovery(...args, event('full', [sourcePool(500)]));
    await vi.waitFor(() => expect(f.read).toHaveBeenCalledOnce());resolve();
    await Promise.all([one, two]);expect(f.read).toHaveBeenCalledOnce();
  });
  it('allows full to recover after a light candidate error while awaiting one incremental snapshot', async () => {
    const f = fixture();f.discover.mockRejectedValueOnce(new Error('RPC temporarily failed'));
    const callbacks = new Map<string, (e: PoolSourceEvent) => void>();
    const subscribe = vi.fn<PoolSourceService['subscribe']>((r, cb) => { callbacks.set(r.type, cb);return vi.fn(); });
    const candidates = createSourceCandidates({ subscribe }, () => profile, f.policy)(request, f.client, {
      current: () => true });
    const first = candidates.next();callbacks.get('light')!(event('light', [sourcePool(500)]));
    expect((await first).value).toMatchObject({ kind: 'known-pools' });
    const pending = candidates.next();
    await vi.waitFor(() => expect(f.discover).toHaveBeenCalledOnce());
    callbacks.get('full')!(event('full', [sourcePool(500)]));
    expect((await pending).value?.pools).toHaveLength(1);expect((await candidates.next()).done).toBe(true);
    expect(subscribe).toHaveBeenCalledTimes(3);expect(f.discover).toHaveBeenCalledTimes(2);
  });
  it('coalesces full already available before starting light work', async () => {
    const f = fixture();const subscribe: PoolSourceService['subscribe'] = (r, callback) => { callback(event(r.type, [sourcePool(500)]));return () => {}; };
    const candidates = createSourceCandidates({ subscribe }, () => profile, f.policy)(request, f.client, {
      current: () => true });
    expect((await candidates.next()).value?.pools).toHaveLength(1);expect((await candidates.next()).done).toBe(true);
    expect(f.discover).toHaveBeenCalledOnce();
  });
  it.each([false, true])('consumes a later source while full is pending even if the first quote succeeded (failed=%s)', async (failed) => {
    const f = fixture(), callbacks = new Map<string, (e: PoolSourceEvent) => void>();
    const subscribe = vi.fn<PoolSourceService['subscribe']>((r, cb) => { callbacks.set(r.type, cb);return vi.fn(); });
    const stages = createSourceCandidates({ subscribe }, () => profile, f.policy)(request, f.client, {
      current: () => true, needsRecovery: () => failed });
    const first = stages.next(), light = event('light', [sourcePool(500)]);
    callbacks.get('light')!(light);expect((await first).value).toMatchObject({ kind: 'known-pools' });
    let next = stages.next();
    if (failed) { await next;next = stages.next(); }
    expect(subscribe.mock.calls[2][0]).toMatchObject({ type: 'light', afterVersion: light.candidateVersion });
    callbacks.get('light')!(event('light', [sourcePool(500), sourcePool(3000)]));
    expect((await next).value).toMatchObject({ kind: 'known-pools', pools: [{ key: sourcePool(500).key }, { key: sourcePool(3000).key }] });
    callbacks.get('full')!(event('full', [sourcePool(500), sourcePool(3000)]));
    const full = await stages.next();expect(full.value?.pools).toHaveLength(2);
    expect((await stages.next()).done).toBe(true);
    expect(f.read.mock.calls.flatMap((call) => call[2]).sort()).toEqual([sourcePool(500).id, sourcePool(3000).id].sort());
  });
  it('cancels metadata-only warmup waiting but leaves the shared collection lease alive', async () => {
    const f = fixture(), controller = new AbortController(), lease = new AbortController();
    const callbacks = new Map<string, (e: PoolSourceEvent) => void>(), stops = new Map<string, ReturnType<typeof vi.fn>>();
    const subscribe: PoolSourceService['subscribe'] = (r, cb) => { const stop = vi.fn();callbacks.set(r.type, cb);stops.set(r.type, stop);return stop; };
    const waiting = vi.fn((active: boolean) => { if (active) controller.abort(); });
    const stages = createSourceCandidates({ subscribe }, () => profile, f.policy)(request, f.client, {
      current: () => true, signal: controller.signal, sourceLease: lease.signal, onSourceWait: waiting });
    await expect(stages.next()).rejects.toMatchObject({ name: 'AbortError' });
    expect(waiting).toHaveBeenCalledWith(true);expect(waiting).toHaveBeenLastCalledWith(false);
    expect(f.read).not.toHaveBeenCalled();expect(stops.get('light')).toHaveBeenCalledOnce();
    expect(stops.get('full')).not.toHaveBeenCalled();lease.abort();expect(stops.get('full')).toHaveBeenCalledOnce();
  });
});
