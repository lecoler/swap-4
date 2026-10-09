import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Address } from 'viem';
import type { AggregatorClient } from '../../src/ecosystems/evm/domains/swap-aggregator/client';
import { discoverCandidatePools, type DiscoveryOptions, type DepthBatchReader } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-discovery';
import { computeV4PoolId } from '../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import type { DiscoveryRequest } from '../../src/ecosystems/evm/domains/swap-aggregator/types';
import { getQuoteCacheSoftTtlMs } from '../../src/ecosystems/evm/config/quote-lifetime';
import { createSourceDiscovery, makeSourceRequest } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/source-discovery';
import { createSourceCandidates } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/source-candidates';
import type { PoolSourceEvent, PoolSourceService, SourceProfile, SourcePool } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/types';
import { poolIdentityCache } from '../../src/ecosystems/evm/domains/swap-aggregator/pool-identity-cache';

const a = (n: number) => `0x${n.toString(16).padStart(40, '0')}` as Address;
const generic = { fee: 500, tickSpacing: 10, hooks: a(0) };
const profile: SourceProfile = { chainId: 4663, common: [a(2)], hot: [], wrappedNative: a(0), revision: 'test',
  managers: [a(10)], networks: {}, lightMs: 1, cacheMs: 30000, timeoutMs: 100 };
const request: DiscoveryRequest = { tokenIn: a(1), tokenOut: a(2), wrappedNative: a(0), maxHops: 4n, intermediates: [],
  v2Sources: [], v3Sources: [], v4Sources: [{ manager: a(10), stateView: a(11), templates: [generic] }] };
const sourcePool = (fee: number): SourcePool => {
  const key = { currency0: a(1), currency1: a(2), ...generic, fee };
  return { id: computeV4PoolId(key), protocol: 2, manager: a(10), token0: a(1), token1: a(2), key, fee,
    queriedTokens: [a(1)], sources: ['directory'], observations: [] };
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
    expect(f.read).toHaveBeenCalledOnce();lease.abort();expect(stops.get('full')).toHaveBeenCalledOnce();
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
  it('allows full to recover after a light candidate error, without resubscribing sources', async () => {
    const f = fixture();f.discover.mockRejectedValueOnce(new Error('RPC temporarily failed'));
    const callbacks = new Map<string, (e: PoolSourceEvent) => void>();
    const subscribe = vi.fn<PoolSourceService['subscribe']>((r, cb) => { callbacks.set(r.type, cb);return vi.fn(); });
    const candidates = createSourceCandidates({ subscribe }, () => profile, f.policy)(request, f.client, {
      current: () => true });
    const pending = candidates.next();callbacks.get('light')!(event('light', [sourcePool(500)]));
    await vi.waitFor(() => expect(f.discover).toHaveBeenCalledOnce());
    callbacks.get('full')!(event('full', [sourcePool(500)]));
    expect((await pending).value?.pools).toHaveLength(1);expect((await candidates.next()).done).toBe(true);
    expect(subscribe).toHaveBeenCalledTimes(2);expect(f.discover).toHaveBeenCalledTimes(2);
  });
  it('coalesces full already available before starting light work', async () => {
    const f = fixture();const subscribe: PoolSourceService['subscribe'] = (r, callback) => { callback(event(r.type, [sourcePool(500)]));return () => {}; };
    const candidates = createSourceCandidates({ subscribe }, () => profile, f.policy)(request, f.client, {
      current: () => true });
    expect((await candidates.next()).value?.pools).toHaveLength(1);expect((await candidates.next()).done).toBe(true);
    expect(f.discover).toHaveBeenCalledOnce();
  });
  it.each([false, true])('only arms one recovery subscription when the first quote failed (%s)', async (failed) => {
    const f = fixture(), callbacks = new Map<string, (e: PoolSourceEvent) => void>();
    const subscribe = vi.fn<PoolSourceService['subscribe']>((r, cb) => { callbacks.set(r.type, cb);return vi.fn(); });
    const stages = createSourceCandidates({ subscribe }, () => profile, f.policy)(request, f.client, {
      current: () => true, needsRecovery: () => failed });
    const first = stages.next(), light = event('light', [sourcePool(500)]);
    callbacks.get('light')!(light);await first;
    const next = stages.next();
    if (failed) {
      expect(subscribe).toHaveBeenCalledTimes(3);
      expect(subscribe.mock.calls[2][0]).toMatchObject({ type: 'light', afterVersion: light.candidateVersion });
      callbacks.get('light')!(event('light', [sourcePool(500), sourcePool(3000)]));
      expect((await next).value?.pools).toHaveLength(2);
      const done = stages.next();
      callbacks.get('full')!(event('full', [sourcePool(500), sourcePool(3000)]));
      expect((await done).done).toBe(true);expect(subscribe).toHaveBeenCalledTimes(3);
      expect(f.read).toHaveBeenCalledTimes(2);expect(f.read.mock.calls[1][2]).toEqual([sourcePool(3000).id]);
    } else {
      expect(subscribe).toHaveBeenCalledTimes(2);
      callbacks.get('full')!(event('full', [sourcePool(500)]));
      expect((await next).done).toBe(true);expect(f.read).toHaveBeenCalledOnce();
    }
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
