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
afterEach(() => vi.useRealTimers());
describe('two-stage candidate session', () => {
  it('requests only full when a fresh cached-route quote already provides the fast result', async () => {
    const f = fixture();const subscribe = vi.fn<PoolSourceService['subscribe']>((r, cb) => { cb(event(r.type, [sourcePool(500)]));return () => {}; });
    const candidates = createSourceCandidates({ subscribe }, () => profile, f.policy)(request, f.client, {
      current: () => true, fullOnly: true, quoteContext: { side: 'EI', amount: '200', inputDecimals: 18, outputDecimals: 18 } });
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
    f.read.mockImplementationOnce(async (_p, _s, ids) => { await new Promise<void>(done => { resolve = done; });return [ids.map(() => 100n), ids.map(() => 1)]; });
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
      current: () => true, quoteContext: { side: 'EO', amount: '100', inputDecimals: 18, outputDecimals: 18 } });
    const pending = candidates.next();callbacks.get('light')!(event('light', [sourcePool(500)]));
    await vi.waitFor(() => expect(f.discover).toHaveBeenCalledOnce());
    callbacks.get('full')!(event('full', [sourcePool(500)]));
    expect((await pending).value?.pools).toHaveLength(1);expect((await candidates.next()).done).toBe(true);
    expect(subscribe).toHaveBeenCalledTimes(2);expect(f.discover).toHaveBeenCalledTimes(2);
  });
  it('coalesces full already available before starting light work', async () => {
    const f = fixture();const subscribe: PoolSourceService['subscribe'] = (r, callback) => { callback(event(r.type, [sourcePool(500)]));return () => {}; };
    const candidates = createSourceCandidates({ subscribe }, () => profile, f.policy)(request, f.client, {
      current: () => true, quoteContext: { side: 'EI', amount: '100', inputDecimals: 18, outputDecimals: 18 } });
    expect((await candidates.next()).value?.pools).toHaveLength(1);expect((await candidates.next()).done).toBe(true);
    expect(f.discover).toHaveBeenCalledOnce();
  });
});
