import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Address, Hex } from 'viem';
import { localPairScope } from '../../src/ecosystems/evm/domains/swap-aggregator/local-pair-scope';
import { poolIdentityCache } from '../../src/ecosystems/evm/domains/swap-aggregator/pool-identity-cache';
import { discoverCandidatePools, type CombinedDepthReader, type DiscoveryOptions } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-discovery';
import { computeV2PoolAddress, computeV3PoolAddress, computeV4PoolId } from '../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import type { AggregatorClient } from '../../src/ecosystems/evm/domains/swap-aggregator/client';
import type { Candidates, DiscoveryRequest } from '../../src/ecosystems/evm/domains/swap-aggregator/types';
import { EMPTY_BOUNDARY } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import { createSourceCandidates } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/source-candidates';
import type { PoolSourceEvent, PoolSourceService, SourceProfile } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/types';
import { getQuoteCacheSoftTtlMs, SWAP_REFRESH_POLICY } from '../../src/ecosystems/evm/config/quote-lifetime';

const a = (n: number) => `0x${n.toString(16).padStart(40, '0')}` as Address;
const hash = `0x${'11'.repeat(32)}` as Hex;
const key = { currency0: a(1), currency1: a(2), fee: 500, tickSpacing: 10, hooks: a(0) };
const profile: SourceProfile = { chainId: 4663, common: [a(2)], hot: [a(3), a(4)], wrappedNative: a(9), revision: 'test',
  managers: [a(12)], networks: {}, lightMs: 1, cacheMs: 30000, timeoutMs: 5000 };
const request: DiscoveryRequest = { tokenIn: a(1), tokenOut: a(2), wrappedNative: a(9), maxHops: 4n, intermediates: [],
  v2Sources: [{ factory: a(10) }], v3Sources: [{ factory: a(11), feeTiers: [500, 3000] }],
  v4Sources: [{ manager: a(12), stateView: a(13), templates: [key] }] };
const event = (extra = false): PoolSourceEvent => ({ type: 'full', chainId: 4663, requestKey: '', collectionId: 1, status: 'ready', dispatchReason: 'settled',
  pools: extra ? [{ id: computeV4PoolId(key), protocol: 2, manager: a(12), key, token0: a(1), token1: a(2), queriedTokens: [a(1)], sources: ['transit'], observations: [] }] : [],
  unresolved: [], candidateVersion: String(extra), settled: true, coverage: 'unknown', sources: [] });
function fixture(v4TemplatesForPair = () => [] as typeof key[]) {
  const combined = vi.fn<CombinedDepthReader>(async (jobs) => jobs.map((j) => [j.ids.map(() => 100n), j.ids.map(() => 1)]));
  const discover = vi.fn((r: DiscoveryRequest, options: DiscoveryOptions) => discoverCandidatePools(r,
    async () => { throw Error('Unexpected separate protocol RPC'); }, { ...options, dynamicPages: true, readTogether: combined }));
  const client = { deployment: { chainId: 4663, revision: 'local-test' }, discover } as unknown as AggregatorClient;
  const callbacks = new Map<string, (e: PoolSourceEvent) => void>();
  const subscribe = vi.fn<PoolSourceService['subscribe']>((r, cb) => { callbacks.set(r.type, cb);return vi.fn(); });
  const policy = { commonTokens: () => profile.common, poolInitCodeHashes: { [a(10)]: hash, [a(11)]: hash }, templateRevision: 'test', v4TemplatesForPair };
  return { combined, client, callbacks, subscribe, stages: createSourceCandidates({ subscribe }, () => profile, policy) };
}
afterEach(async () => { await poolIdentityCache.flush();poolIdentityCache.clearMemory();vi.useRealTimers(); });
describe('local V2/V3 candidate lane', () => {
  it('reads base V4 templates with local protocols before HTTP, without expanding the hot graph', async () => {
    const f = fixture(() => [key]), iterator = f.stages(request, f.client, { current: () => true });
    const first = (await iterator.next()).value as Candidates;
    expect(f.combined).toHaveBeenCalledOnce();
    expect(f.combined.mock.calls[0][0].map((j) => j.protocol)).toEqual([0, 1, 2]);
    expect(first.pools.some((p) => p.protocol === 2 && p.key.currency0 === a(1) && p.key.currency1 === a(2))).toBe(true);
    expect(first.pools.filter((p) => p.protocol === 2).every((p) =>
      !profile.hot.includes(p.key.currency0) && !profile.hot.includes(p.key.currency1))).toBe(true);
    f.callbacks.get('full')!(event(true));
    await iterator.next();
    expect(f.combined).toHaveBeenCalledOnce();
    await iterator.return(undefined);
  });
  it('keeps the four-hop common bridge, deduplicates native/wrapped and excludes the non-endpoint hot clique', () => {
    const scope = localPairScope(a(1), a(5), [a(0), a(9), a(2), a(2)], [a(3), a(4), a(3)], a(9));
    expect(scope.allowed(a(3), a(4))).toBe(false);
    expect([scope.allowed(a(1), a(3)), scope.allowed(a(3), a(2)), scope.allowed(a(2), a(4)), scope.allowed(a(4), a(5))]).toEqual([true, true, true, true]);
    expect(scope.currencies.filter((x) => x === a(9))).toHaveLength(1);
    expect(scope.currencies).not.toContain(a(0));
    expect(localPairScope(a(3), a(5), [a(2)], [a(3), a(4)], a(9)).allowed(a(3), a(4))).toBe(true);
  });
  it('returns without any Worker response, combines protocols in one RPC and reads only the new V4 pool later', async () => {
    const f = fixture(), iterator = f.stages(request, f.client, { current: () => true });
    const first = (await iterator.next()).value as Candidates;
    expect(first.hasRoute).toBe(true);expect(f.combined).toHaveBeenCalledOnce();
    expect(f.combined.mock.calls[0][0].map((j) => j.protocol)).toEqual([0, 1]);
    expect(first.pools.some((p) => p.protocol === 1)).toBe(true);
    f.callbacks.get('full')!(event(true));
    const full = (await iterator.next()).value!;
    expect(f.combined).toHaveBeenCalledTimes(2);
    expect(f.combined.mock.calls[1][0].map((j) => j.protocol)).toEqual([2]);
    expect(full.pools.length).toBe(first.pools.length + 1);
    expect((await iterator.next()).done).toBe(true);
  });
  it('coalesces already-ready Worker data into the initial batch and suppresses an identical full stage', async () => {
    const f = fixture(), iterator = f.stages(request, f.client, { current: () => true });
    const first = iterator.next();f.callbacks.get('full')!(event(false));
    expect((await first).value!.hasRoute).toBe(true);
    expect((await iterator.next()).done).toBe(true);expect(f.combined).toHaveBeenCalledOnce();
  });
  it('retains V3 discoveries when every V2 pool is absent', async () => {
    const f = fixture();f.combined.mockImplementation(async (jobs) => jobs.map((j) => [j.ids.map(() => j.protocol === 0 ? 0n : 100n), j.ids.map(() => j.protocol === 0 ? 0 : 1)]));
    const iterator = f.stages(request, f.client, { current: () => true });
    const result = (await iterator.next()).value as Candidates;
    expect(result.hasRoute).toBe(true);expect(result.pools.every((p) => p.protocol === 1)).toBe(true);
    await iterator.return(undefined);
  });
  it('can improve a local quote from light identities without another depth read, then completes full', async () => {
    let quoted = false;
    const f = fixture(), iterator = f.stages(request, f.client, { current: () => true, needsRecovery: () => !quoted });
    await iterator.next();quoted = true;f.callbacks.get('light')!({ ...event(true), type: 'light' });
    const next = iterator.next();await Promise.resolve();await Promise.resolve();
    expect(f.combined).toHaveBeenCalledOnce();
    expect((await next).value).toMatchObject({ kind: 'known-pools' });
    f.callbacks.get('full')!(event(true));expect((await iterator.next()).value!.pools.some((p: Candidates['pools'][number]) => p.protocol === 2)).toBe(true);
    expect(f.combined).toHaveBeenCalledTimes(2);expect((await iterator.next()).done).toBe(true);
  });
  it('shares common/hot bridge state across endpoints but rereads after TTL', async () => {
    vi.useFakeTimers();vi.setSystemTime(100000);
    const f = fixture(), run = async (token: Address) => {
      const iterator = f.stages({ ...request, tokenIn: token }, f.client, { current: () => true });
      await iterator.next();await iterator.return(undefined);
    };
    await run(a(1));await run(a(5));
    const bridge = computeV2PoolAddress(a(10), a(2), a(3), hash).toLowerCase();
    expect(f.combined.mock.calls[0][0].flatMap((j) => j.ids.map((x) => x.toLowerCase()))).toContain(bridge);
    expect(f.combined.mock.calls[1][0].flatMap((j) => j.ids.map((x) => x.toLowerCase()))).not.toContain(bridge);
    vi.setSystemTime(100000 + getQuoteCacheSoftTtlMs(4663) + 1);await run(a(5));
    expect(f.combined.mock.calls[2][0].flatMap((j) => j.ids.map((x) => x.toLowerCase()))).toContain(bridge);
  });
  it('treats a fixed inner leg as one hop and discovers only its fundraising side', async () => {
    const f = fixture();
    const last = { ...EMPTY_BOUNDARY, enabled: true, internalMarket: true, tokenIn: a(2), tokenOut: a(6), adapter: a(80), data: '0x12' as Hex };
    const iterator = f.stages({ ...request, tokenOut: a(6) }, f.client, { current: () => true, boundaries: { last } });
    const c = (await iterator.next()).value as Candidates;
    expect(c.hasRoute).toBe(true);expect(c.last).toEqual(last);expect(c.maxHops).toBe(4n);
    expect(c.pools.every((p) => p.key.currency0 !== a(6) && p.key.currency1 !== a(6))).toBe(true);
    await iterator.return(undefined);
  });
  it('discovers a newly funded fee tier and updates depths instead of fixing an old winner', async () => {
    vi.useFakeTimers();vi.setSystemTime(100000);
    const f = fixture(), fresh = computeV3PoolAddress(a(11), a(1), a(2), 3000, hash).toLowerCase();
    let added = false;
    f.combined.mockImplementation(async (jobs) => jobs.map((job) => [
      job.ids.map((id) => id.toLowerCase() === fresh ? added ? 900n : 0n : 100n),
      job.ids.map((id) => id.toLowerCase() === fresh && !added ? 0 : 1),
    ]));
    const get = async () => {
      const iterator = f.stages(request, f.client, { current: () => true });
      const value = (await iterator.next()).value as Candidates;await iterator.return(undefined);return value;
    };
    expect((await get()).pools.some((p) => p.pool.toLowerCase() === fresh)).toBe(false);
    added = true;vi.setSystemTime(100000 + getQuoteCacheSoftTtlMs(4663) + 1);
    expect((await get()).pools.some((p) => p.pool.toLowerCase() === fresh)).toBe(false);
    vi.setSystemTime(100000 + SWAP_REFRESH_POLICY.routeRediscoveryMs);
    const updated = await get(), index = updated.pools.findIndex((p) => p.pool.toLowerCase() === fresh);
    expect(index).toBeGreaterThanOrEqual(0);expect(updated.depths[index]).toBe(900n);
  });
  it('continues with Worker candidates when the local RPC fails', async () => {
    const f = fixture();f.combined.mockRejectedValueOnce(Error('temporary RPC error'));
    const iterator = f.stages(request, f.client, { current: () => true }), pending = iterator.next();
    await vi.waitFor(() => expect(f.combined).toHaveBeenCalledOnce());
    f.callbacks.get('full')!(event(true));expect((await pending).value!.hasRoute).toBe(true);
    expect((await iterator.next()).done).toBe(true);
  });
});
