import { beforeEach, describe, expect, it, vi } from 'vitest';
import { decodeFunctionData, encodeFunctionResult, parseAbi, type Address, type Hex } from 'viem';
import { buildRiskCacheKey, clearRiskCache, loadCachedRisk, RISK_CACHE_TTL_MS, setCachedRisk } from '../../src/ecosystems/evm/domains/risk/risk-cache';
import { createCachedPoolReader } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/cached-pools';
import { createPoolIdentityReader } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-identity';
import { createDirectoryDiscovery } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/directory-discovery';
import { V4PoolDirectory } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-directory';
import { AggregatorClient } from '../../src/ecosystems/evm/domains/swap-aggregator/client';
import { discoverCandidatePools, type DepthBatchReader, type DiscoveryOptions } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-discovery';
import { computeV2PoolAddress, computeV3PoolAddress, computeV4PoolId, orderedTokens } from '../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import { MULTICALL3_READ_ABI } from '../../src/ecosystems/evm/domains/rpc/read-multicall';
import { EMPTY_BOUNDARY } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import type { DiscoveryRequest, Pool } from '../../src/ecosystems/evm/domains/swap-aggregator/types';

const addr = (n: number) => `0x${n.toString(16).padStart(40, '0')}` as Address;
const zero = addr(0), a = addr(1), common = addr(2), bridge = addr(3), unrelated = addr(4);
const factory2 = addr(90), factory3 = addr(91), manager = addr(92), reader = addr(93);
const hash = `0x${'11'.repeat(32)}` as Hex, hashes = { [factory2]: hash, [factory3]: hash };
const request: DiscoveryRequest = { tokenIn: common, tokenOut: a, wrappedNative: zero, intermediates: [], maxHops: 4n,
  v2Sources: [{ factory: factory2 }], v3Sources: [{ factory: factory3, feeTiers: [100, 500] }],
  v4Sources: [{ manager, stateView: reader, templates: [] }] };
const abi = parseAbi(['function token0() view returns (address)', 'function token1() view returns (address)',
  'function factory() view returns (address)', 'function fee() view returns (uint24)']);
const makePool = (protocol: 0 | 1, x = a, y = bridge, fee = 600): Pool => ({ protocol, source: protocol === 0 ? factory2 : factory3,
  reader: zero, sourceIndex: 0n, pool: (protocol === 0 ? computeV2PoolAddress(factory2, x, y, hash) : computeV3PoolAddress(factory3, x, y, fee, hash)).toLowerCase() as Address,
  key: { currency0: orderedTokens(x, y)[0], currency1: orderedTokens(x, y)[1], fee: protocol === 0 ? 0 : fee, tickSpacing: 0, hooks: zero } });
const hint = (pool: Pool) => ({ liquidity_type: pool.protocol === 0 ? 'UniV2' : 'UniV3', pair: pool.pool,
  name: 'untrusted display name', pool_fee: '0.999', liquidity: '999999999999' });
const cache = (token: Address, dex: unknown, chainId = 4663, time = Date.now()) =>
  setCachedRisk(buildRiskCacheKey(chainId, token), { token_symbol: 'TEST', ...{ dex } }, time);
function fixture(pools: Pool[]) {
  const metadata = new Map(pools.map((p) => [p.pool.toLowerCase(), p]));
  const call = vi.fn(async (args: { data?: Hex }) => {
    const decoded = decodeFunctionData({ abi: MULTICALL3_READ_ABI, data: args.data! });
    const values = decoded.args[0].map((item) => {
      const p = metadata.get(item.target.toLowerCase());
      const { functionName } = decodeFunctionData({ abi, data: item.callData });
      if (!p) return { success: false, returnData: '0x' as Hex };
      const result = { token0: p.key.currency0, token1: p.key.currency1, factory: p.source, fee: p.key.fee }[functionName];
      return { success: true, returnData: encodeFunctionResult({ abi, functionName, result }) };
    });
    return { data: encodeFunctionResult({ abi: MULTICALL3_READ_ABI, functionName: 'aggregate3', result: values }) };
  });
  const readDepthBatch = vi.fn<DepthBatchReader>(async (_protocol, _source, ids) => [ids.map(() => 100n), ids.map(() => 1)]);
  const discover = vi.fn((r: DiscoveryRequest, options: DiscoveryOptions) => discoverCandidatePools(r, readDepthBatch, { ...options, initCodeHashes: hashes }));
  const client = { deployment: { chainId: 4663 }, rpc: { call }, discover, readDepthBatch } as unknown as AggregatorClient;
  const directory = new V4PoolDirectory({ chainId: 4663, endpoint: 'https://directory.example/pools', pageSize: 1000, cacheMs: 30000, timeoutMs: 1000 });
  const load = vi.spyOn(directory, 'loadTokens').mockResolvedValue([]);
  const config = { directory, commonTokens: () => [common], poolInitCodeHashes: hashes,
    templateRevision: 'cache-test', v4TemplatesForPair: () => [] };
  return { call, client, readDepthBatch, discover, load, config, metadata };
}
beforeEach(() => clearRiskCache());

describe('independent source pool identity', () => {
  it('defers missing identities without caching a failure, then resolves them in full', async () => {
    const known = makePool(0), missing = makePool(1), f = fixture([known, missing]);
    const read = createPoolIdentityReader(hashes);
    const hints = [
      { protocol: 0 as const, address: known.pool, tokens: new Set([a]), token0: a, token1: bridge },
      { protocol: 1 as const, address: missing.pool, tokens: new Set([a]) },
    ];
    expect(await read(request, f.client, hints, () => true, false)).toEqual([known]);
    expect(f.call).not.toHaveBeenCalled();
    expect(await read(request, f.client, hints, () => true)).toEqual([known, missing]);
    expect(f.call).toHaveBeenCalledOnce();
    expect(await read(request, f.client, hints, () => true, false)).toEqual([known, missing]);
    expect(f.call).toHaveBeenCalledOnce();
  });
  it('proves V2 and configured/nonstandard V3 fee addresses locally before the normal depth read', async () => {
    const pools = [makePool(0), makePool(1, a, common, 500), makePool(1)], f = fixture(pools);
    const hints = pools.map((p) => ({ protocol: p.protocol as 0 | 1, address: p.pool, tokens: new Set([a]),
      token0: p.key.currency1, token1: p.key.currency0, fee: p.key.fee === 500 ? undefined : p.key.fee }));
    expect(await createPoolIdentityReader(hashes)(request, f.client, hints, () => true)).toEqual(pools);
    expect(f.call).not.toHaveBeenCalled();expect(f.readDepthBatch).not.toHaveBeenCalled();
  });
  it('does not probe a second protocol after an exact locally verified match', async () => {
    const p = makePool(1, a, common, 500), f = fixture([p]);
    const hints = ([0, 1] as const).map((protocol) => ({ protocol, address: p.pool, tokens: new Set([a]), token0: a, token1: common }));
    expect(await createPoolIdentityReader(hashes)(request, f.client, hints, () => true)).toEqual([p]);
    expect(f.call).not.toHaveBeenCalled();
  });
  it('uses the bounded chain fallback for incomplete or incorrect metadata and rejects unsupported factories', async () => {
    const p = makePool(1), f = fixture([p]), read = createPoolIdentityReader(hashes);
    const supplied = { protocol: 1 as const, address: p.pool, tokens: new Set([a]), token0: a, token1: unrelated, fee: 100 };
    expect(await read(request, f.client, [supplied], () => true)).toEqual([p]);
    expect(f.call).toHaveBeenCalledOnce();
    expect(await read({ ...request, v3Sources: [{ factory: addr(99), feeTiers: [600] }] }, f.client, [supplied], () => true)).toEqual([]);
    const f2 = fixture([p]);
    expect(await createPoolIdentityReader(hashes)(request, f2.client, [{ protocol: 1, address: p.pool, tokens: new Set([a]) }], () => true)).toEqual([p]);
    expect(f2.call).toHaveBeenCalledOnce();
  });
  it('does not accept a spoofed pool address or an unrelated token pair', async () => {
    const p = { ...makePool(0), pool: addr(50) }, f = fixture([p]);
    expect(await createPoolIdentityReader(hashes)(request, f.client, [{ protocol: 0, address: p.pool, tokens: new Set([a]),
      token0: p.key.currency0, token1: p.key.currency1 }], () => true)).toEqual([]);
    const valid = makePool(0), other = fixture([valid]);
    expect(await createPoolIdentityReader(hashes)(request, other.client, [{ protocol: 0, address: valid.pool, tokens: new Set([unrelated]),
      token0: valid.key.currency0, token1: valid.key.currency1 }], () => true)).toEqual([]);
  });
});

describe('optional cached pool evidence', () => {
  it('does not request or await risk on a miss, expired/null cache, wrong chain or pending risk request', async () => {
    const p = makePool(0), f = fixture([p]);
    cache(a, [hint(p)], 56);
    cache(common, [hint(p)], 4663, Date.now() - RISK_CACHE_TTL_MS - 1);
    setCachedRisk(buildRiskCacheKey(4663, bridge), null);
    let finish!:(value: null) => void;
    const pending = loadCachedRisk(buildRiskCacheKey(4663, a), () => new Promise((resolve) => { finish = resolve; }));
    const fetch = vi.spyOn(globalThis, 'fetch');
    try {
      expect(await createCachedPoolReader(hashes)(request, f.client, [a, common, bridge], () => true)).toEqual([]);
      expect(f.call).not.toHaveBeenCalled();expect(fetch).not.toHaveBeenCalled();
    } finally { finish(null);await pending;fetch.mockRestore(); }
  });
  it('validates V2/V3 identities in one batch, ignores display claims and caches identity without depth', async () => {
    const pools = [makePool(0), makePool(1)], f = fixture(pools), read = createCachedPoolReader(hashes);
    cache(a, [...pools.map(hint), hint(pools[0]), { liquidity_type: 'UniV4', pair: pools[0].pool }, null, { pair: '0x123' }]);
    expect(await read(request, f.client, [a], () => true)).toEqual(pools);
    expect(f.call).toHaveBeenCalledOnce();
    expect(await read(request, f.client, [a], () => true)).toEqual(pools);
    expect(f.call).toHaveBeenCalledOnce();expect(f.readDepthBatch).not.toHaveBeenCalled();
    // Source revision and chain scope cannot reuse identity from another configuration.
    expect(await read({ ...request, v2Sources: [{ factory: addr(99) }], v3Sources: [] }, f.client, [a], () => true)).toEqual([]);
    cache(a, [], 4663);
    expect(await read(request, f.client, [a], () => true)).toEqual([]);
  });
  it('rejects spoofed factory, unrelated pair, wrong fee/hash, zero token and reverting getters independently', async () => {
    const valid = makePool(1), unrelatedPool = makePool(0, bridge, unrelated), badFactory = { ...makePool(0), pool: addr(50), source: addr(51) };
    const wrongFee = { ...makePool(1, a, common), key: { ...makePool(1, a, common).key, fee: 3000 } };
    const fake = { ...makePool(0, a, common), pool: addr(52) }, native = makePool(0, zero, a);
    const pools = [badFactory, unrelatedPool, wrongFee, fake, native, valid], f = fixture(pools);
    cache(a, [...pools.map(hint), { liquidity_type: 'UniV2', pair: addr(60) }]);
    expect(await createCachedPoolReader(hashes)(request, f.client, [a], () => true)).toEqual([valid]);
  });
  it('keeps base discovery available on metadata RPC failure and discards late cancelled results', async () => {
    const p = makePool(0), f = fixture([p]);cache(a, [hint(p)]);
    f.call.mockRejectedValueOnce(new Error('offline'));
    const result = await createDirectoryDiscovery(f.config)(request, f.client);
    expect(result.hasRoute).toBe(true);expect(f.discover.mock.calls[0][1].knownAddressPools).toEqual([]);
    let active = true;
    const raw = f.call.getMockImplementation()!;
    f.call.mockImplementationOnce(async (args) => { const value = await raw(args);active = false;return value; });
    expect(await createCachedPoolReader(hashes)(request, f.client, [a], () => active)).toEqual([]);
  });
  it('bounds metadata batches and deduplicates multiple cached tokens naming the same pool', async () => {
    const pools = Array.from({ length: 66 }, (_, i) => makePool(0, a, addr(100 + i))), f = fixture(pools);
    cache(a, pools.map(hint));cache(addr(100), [hint(pools[0])]);
    expect(await createCachedPoolReader(hashes)(request, f.client, [a, addr(100)], () => true)).toHaveLength(66);
    expect(f.call).toHaveBeenCalledTimes(2);
  });
});

describe('cached pools in new-mode candidate discovery', () => {
  it('finishes cached-pool metadata before starting directory depth RPCs', async () => {
    const p = makePool(0), f = fixture([p]);cache(a, [hint(p)]);
    const key = { currency0: a, currency1: unrelated, fee: 500, tickSpacing: 10, hooks: zero };
    f.load.mockResolvedValue([{ key, poolManager: manager, poolId: computeV4PoolId(key), initializedBlock: 1n, initializedBlockHash: hash }]);
    let release!:() => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const raw = f.call.getMockImplementation()!;
    f.call.mockImplementationOnce(async (args) => { await gate;return raw(args); });
    const pending = createDirectoryDiscovery(f.config)(request, f.client);
    try {
      await vi.waitFor(() => expect(f.load).toHaveBeenCalledOnce());
      expect(f.call).toHaveBeenCalledOnce();expect(f.readDepthBatch).not.toHaveBeenCalled();
    } finally { release();await pending; }
    expect(f.readDepthBatch.mock.calls[0][0]).toBe(2);
    expect(f.discover.mock.calls[0][1].knownAddressPools).toEqual([p]);
  });
  it.each([false, true])('keeps exact cached pools and common connectors without V4-parent V2/V3 expansion (directory=%s)', async (withDirectory) => {
    const p = makePool(1), f = fixture([p]);cache(a, [hint(p)]);
    const key = { currency0: a, currency1: unrelated, fee: 500, tickSpacing: 10, hooks: zero };
    f.load.mockResolvedValue([{ key, poolManager: manager, poolId: computeV4PoolId(key), initializedBlock: 1n, initializedBlockHash: hash }]);
    const discovery = createDirectoryDiscovery({ ...f.config, directoryExcludedTokens: () => withDirectory ? [] : [a] });
    const result = await discovery(request, f.client);
    expect(result.pools).toContainEqual(p);expect(result.currencies).toContain(bridge);
    const reads = (protocol: number) => f.readDepthBatch.mock.calls.filter(([p]) => p === protocol).flatMap(([, , ids]) => ids).map((s) => s.toLowerCase());
    expect(reads(1)).toContain(p.pool);
    expect(reads(0)).toContain(computeV2PoolAddress(factory2, common, bridge, hash).toLowerCase());
    expect(reads(0)).not.toContain(computeV2PoolAddress(factory2, a, bridge, hash).toLowerCase());
    expect(reads(0)).not.toContain(computeV2PoolAddress(factory2, common, unrelated, hash).toLowerCase());
    expect(reads(1)).not.toContain(computeV3PoolAddress(factory3, a, unrelated, 100, hash).toLowerCase());
    expect(f.discover.mock.calls[0][1].v4TemplatesForPair?.(request.v4Sources[0], common, bridge)).toEqual([]);
    if (withDirectory) expect(reads(2)).toContain(computeV4PoolId(key)); else expect(f.load).not.toHaveBeenCalled();
    const rpcBefore = f.call.mock.calls.length, depthsBefore = f.readDepthBatch.mock.calls.length;
    await discovery(request, f.client);
    expect(f.call.mock.calls.length).toBe(rpcBefore);expect(f.readDepthBatch.mock.calls.length).toBeGreaterThan(depthsBefore);
  });
  it('uses one cache snapshot throughout initial search/fallback and picks up late data only next search', async () => {
    const p = makePool(0), f = fixture([p]), discovery = createDirectoryDiscovery(f.config);
    f.load.mockImplementationOnce(async () => { cache(a, [hint(p)]);return []; });
    const first = await discovery(request, f.client);
    expect(f.discover.mock.calls[0][1].knownAddressPools).toEqual([]);
    await discovery.expand(request, f.client, first);
    expect(f.discover.mock.calls[1][1].knownAddressPools).toEqual([]);expect(f.call).not.toHaveBeenCalled();
    await discovery(request, f.client);
    expect(f.discover.mock.calls[2][1].knownAddressPools).toEqual([p]);expect(f.call).toHaveBeenCalledOnce();
  });
  it('never supplements a fixed internal token with other cached pools', async () => {
    const p = makePool(0), f = fixture([p]);cache(a, [hint(p)]);
    const last = { ...EMPTY_BOUNDARY, enabled: true, internalMarket: true, tokenIn: bridge, tokenOut: a, adapter: addr(95), data: '0x12' as Hex };
    const result = await createDirectoryDiscovery(f.config)(request, f.client, { boundaries: { last } });
    expect(result.last).toEqual(last);expect(f.call).not.toHaveBeenCalled();expect(f.load).not.toHaveBeenCalled();
    expect(f.discover.mock.calls[0][1].knownAddressPools).toEqual([]);
  });
});
