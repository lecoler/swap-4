import { describe, expect, it, vi } from 'vitest';
import type { Address } from 'viem';
import { AggregatorClient } from '../../src/ecosystems/evm/domains/swap-aggregator/client';
import { discoverCandidatePools, type CombinedDepthReader, type DepthBatchReader, type DiscoveryOptions } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-discovery';
import { EMPTY_BOUNDARY } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import { computeV4PoolId, orderedTokens } from '../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import type { Boundary, Candidates, DiscoveryRequest } from '../../src/ecosystems/evm/domains/swap-aggregator/types';
import { createDirectoryDiscovery } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/directory-discovery';
import { V4PoolDirectory, type DirectoryPool } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-directory';
import { ROBINHOOD_HOT_TOKENS } from '../../src/ecosystems/evm/config/profiles/robinhood/tokens';

const addr = (n: number) => `0x${n.toString(16).padStart(40, '0')}` as Address;
const zero = addr(0), a = addr(1), b = addr(2), manager = addr(90), reader = addr(91);
const generic = { fee: 3000, tickSpacing: 60, hooks: zero };
const pool = (x: Address, y: Address, template = generic): DirectoryPool => {
  const [currency0, currency1] = orderedTokens(x, y), key = { currency0, currency1, ...template };
  return { key, poolId: computeV4PoolId(key), poolManager: manager, initializedBlock: 1n, initializedBlockHash: `0x${'11'.repeat(32)}` };
};
function fixture(pools: DirectoryPool[] = [], common: Address[] = []) {
  const directory = new V4PoolDirectory({ chainId: 4663, endpoint: 'https://directory.example/pools', pageSize: 1000, cacheMs: 30_000, timeoutMs: 1000 });
  const load = vi.spyOn(directory, 'loadTokens').mockImplementation(async (tokens) =>
    pools.filter((p) => tokens.includes(p.key.currency0) || tokens.includes(p.key.currency1)));
  const request: DiscoveryRequest = { tokenIn: a, tokenOut: b, intermediates: [], maxHops: 4n, wrappedNative: zero,
    v2Sources: [{ factory: addr(93) }], v3Sources: [{ factory: addr(94), feeTiers: [100, 500] }],
    v4Sources: [{ manager, stateView: reader, templates: [{ fee: 8888, tickSpacing: 22, hooks: zero }] }] };
  const empty: Candidates = { tokenIn: a, tokenOut: b, currencies: [a, b], wrappedNative: zero, maxHops: 4n,
    first: EMPTY_BOUNDARY, last: EMPTY_BOUNDARY, pools: [], depths: [], depthStates: [], hasRoute: false, discoveryComplete: true, failures: [], liquidityFiltered: false };
  const find = vi.fn(async (_r: DiscoveryRequest, _c: { first?: Boundary; last?: Boundary }) => empty);
  const discover = vi.fn(async (_r: DiscoveryRequest, _c: DiscoveryOptions) => empty);
  const readDepthBatch = vi.fn<DepthBatchReader>(async (_protocol, _source, ids) => [ids.map(() => 100n), ids.map(() => 1)]);
  const client = { deployment: { chainId: 4663 }, findCandidates: find, discover, readDepthBatch } as unknown as AggregatorClient;
  const config = { directory, commonTokens: () => common, templateRevision: 'test',
    v4TemplatesForPair: () => [generic] };
  return { config, request, client, find, discover, load, empty, readDepthBatch };
}

describe('mode-owned unified directory depth discovery', () => {
  it.each([false, true])('queries a hot endpoint in either direction while excluding a common endpoint (%s)', async (reverse) => {
    const hot = ROBINHOOD_HOT_TOKENS[0].address.toLowerCase() as Address;
    const f = fixture([pool(hot, b)], [b]);
    const request = { ...f.request, tokenIn: reverse ? b : hot, tokenOut: reverse ? hot : b };
    await createDirectoryDiscovery(f.config)(request, f.client);
    expect(f.load.mock.calls.map(([tokens]) => tokens)).toEqual([[hot]]);
    expect(f.discover.mock.calls[0][1].knownV4Pools).toHaveLength(1);
  });
  it('queries both hot endpoints, but does not add the whole hot list as intermediates', async () => {
    const [first, second] = ROBINHOOD_HOT_TOKENS.slice(0, 2).map((token) => token.address.toLowerCase() as Address);
    const f = fixture([pool(first, second)]);
    await createDirectoryDiscovery(f.config)({ ...f.request, tokenIn: first, tokenOut: second }, f.client);
    expect(f.load.mock.calls.map(([tokens]) => tokens)).toEqual([[first, second]]);
    expect(f.discover.mock.calls[0][0].intermediates).toEqual([]);
  });
  it.each(['first', 'last'] as const)('preserves the zero-liquidity custom Hook on a fixed %s leg', async (position) => {
    const custom = pool(position === 'first' ? a : b, addr(3), { ...generic, hooks: addr(77) });
    const f = fixture([custom]);
    f.readDepthBatch.mockResolvedValue([[0n], [2]]);
    const boundary: Boundary = { ...EMPTY_BOUNDARY, enabled: true,
      tokenIn: position === 'first' ? a : addr(3), tokenOut: position === 'first' ? addr(3) : b,
      pool: { protocol: 2, source: manager, reader, pool: zero, sourceIndex: 0n, key: custom.key } };
    await createDirectoryDiscovery({ ...f.config, boundaries: () => ({ [position]: boundary }) })(f.request, f.client);
    const [request, options] = f.discover.mock.calls[0];
    expect(request.intermediates).toContain(addr(3));
    expect(options[position]).toEqual(boundary);
    expect(options.knownV4Pools).toEqual([boundary.pool]);
  });
  it.each([[a, b], [b, a]])('skips the backend for a common pair and keeps built-in templates and real endpoints', async (tokenIn, tokenOut) => {
    const f = fixture([], [a, b]);
    const first = { ...EMPTY_BOUNDARY, enabled: true, tokenIn, tokenOut: addr(9) };
    const request = { ...f.request, tokenIn, tokenOut };
    await createDirectoryDiscovery({ ...f.config, boundaries: () => ({ first }) })(request, f.client);
    expect(f.load).not.toHaveBeenCalled(); expect(f.find).not.toHaveBeenCalled();
    expect(f.readDepthBatch).not.toHaveBeenCalled();
    const [found, options] = f.discover.mock.calls[0];
    expect(found.tokenIn).toBe(tokenIn); expect(found.tokenOut).toBe(tokenOut);
    expect(found.v4Sources).toEqual(request.v4Sources); expect(options.first).toEqual(first);
    expect(options.knownV4Pools).toBeUndefined(); expect(options.resolveV4Pools).toBeUndefined();
    expect(found.intermediates).toEqual([a, b]);
  });
  it.each([true, false])('queries only the real ordinary token when the other endpoint is excluded', async (excludedFirst) => {
    const f = fixture([pool(a, addr(3)), pool(b, addr(50))], [b]);
    const request = { ...f.request, tokenIn: excludedFirst ? b : a, tokenOut: excludedFirst ? a : b };
    await createDirectoryDiscovery(f.config)(request, f.client);
    expect(f.load.mock.calls[0][0]).toEqual([a]);
    const found = f.discover.mock.calls[0][0];
    expect(found.tokenIn).toBe(request.tokenIn); expect(found.tokenOut).toBe(request.tokenOut);
    expect(found.intermediates).toEqual([addr(3)]);
    expect(found.intermediates).not.toContain(addr(50));
  });
  it('treats the former filler address as a real currency without injecting a replacement', async () => {
    const token = '0x1111111111111111111111111111111111111111' as Address;
    const f = fixture([pool(a, token)], [b]);
    await createDirectoryDiscovery(f.config)({ ...f.request, tokenIn: token }, f.client);
    expect(f.load.mock.calls[0][0]).toEqual([token]);
    expect(f.discover.mock.calls[0][0].tokenIn).toBe(token);
    expect(f.discover.mock.calls[0][0].intermediates).toEqual([a]);
  });
  it('uses exact backend pools and the same depth path with five intermediates without cross-multiplying backend tuples', async () => {
    const observed = { fee: 8388608, tickSpacing: 17, hooks: addr(76) };
    const f = fixture([pool(a, addr(3), observed), pool(a, addr(3), observed), pool(b, addr(4))], [addr(5), addr(6), addr(7)]);
    const discovery = createDirectoryDiscovery(f.config);
    const initial = await discovery(f.request, f.client);
    expect(f.find).not.toHaveBeenCalled(); expect(f.discover).toHaveBeenCalledTimes(1);
    expect(f.discover.mock.calls[0][0].intermediates).toEqual([addr(5), addr(6), addr(7)]);
    await discovery.expand(f.request, f.client, initial);
    const [request, options] = f.discover.mock.calls[1];
    expect(request.intermediates).toEqual([addr(5), addr(6), addr(7), addr(3), addr(4)]);
    expect(request.tokenIn).toBe(a); expect(request.tokenOut).toBe(b); expect(request.maxHops).toBe(4n);
    expect(request.v2Sources).toEqual(f.request.v2Sources); expect(request.v3Sources).toEqual(f.request.v3Sources);
    expect(options.knownV4Pools).toHaveLength(2);
    expect(options.knownV4Pools?.filter((p) => p.key.hooks === observed.hooks)).toHaveLength(1);
    expect(options.v4TemplatesForPair?.(request.v4Sources[0], a, b)).toEqual([generic]);
    expect(f.load).toHaveBeenCalledTimes(1);
    expect(options.resolveV4Pools).toBeTypeOf('function');
    expect(f.readDepthBatch).toHaveBeenCalledTimes(1);
  });
  it('uses the same bounded reads beyond five without truncation or different protocol currency lists', async () => {
    const mids = Array.from({ length: 6 }, (_, i) => addr(i + 3));
    const f = fixture(mids.map((coin) => pool(a, coin)));
    const discovery = createDirectoryDiscovery(f.config);
    const initial = await discovery(f.request, f.client);
    expect(f.find).not.toHaveBeenCalled(); expect(f.discover).toHaveBeenCalledTimes(1);
    expect(f.discover.mock.calls[0][0].intermediates).toEqual([]);
    await discovery.expand(f.request, f.client, initial);
    const [request, options] = f.discover.mock.calls[1];
    expect(request.intermediates).toEqual(mids);
    expect(options.v4TemplatesForPair?.(request.v4Sources[0], a, b)).toEqual([generic]);
    expect(options.knownV4Pools).toHaveLength(6);
    expect(options.knownV4Pools?.every((p) => p.source === manager && p.reader === reader)).toBe(true);
    expect(f.load).toHaveBeenCalledTimes(1);
    expect(f.readDepthBatch).toHaveBeenCalledTimes(1);
  });
  it('does not expand a common endpoint market and retains native/wrapped nodes', async () => {
    const mids = Array.from({ length: 5 }, (_, i) => addr(i + 3));
    const weth = addr(80), unrelated = addr(81);
    const f = fixture([pool(zero, unrelated), ...mids.map((coin) => pool(b, coin))], [zero, weth]);
    const discovery = createDirectoryDiscovery(f.config);
    const request = { ...f.request, tokenIn: zero, wrappedNative: weth };
    const initial = await discovery(request, f.client);
    expect(f.find).not.toHaveBeenCalled();
    expect(f.discover.mock.calls[0][0].intermediates).toEqual([weth]);
    await discovery.expand(request, f.client, initial);
    expect(f.discover.mock.calls[1][0].intermediates).toEqual([weth, ...mids]);
    expect(f.discover.mock.calls[1][0].intermediates).not.toContain(unrelated);
  });
  it('keeps custom hooks alongside fixed legs and their linking currencies without a hook registry', async () => {
    const custom = pool(a, addr(3), { ...generic, hooks: addr(77) });
    const f = fixture([custom, pool(b, addr(4))], [addr(3)]);
    const last: Boundary = { ...EMPTY_BOUNDARY, enabled: true, tokenIn: addr(5), tokenOut: b };
    const result = await createDirectoryDiscovery({ ...f.config, boundaries: () => ({ last }) })(f.request, f.client);
    expect(f.discover.mock.calls[0][1].last).toEqual(last);
    expect(f.discover.mock.calls[0][0].intermediates).toContain(addr(5));
    expect(f.discover.mock.calls[0][1].knownV4Pools).toHaveLength(2);
    expect(f.discover.mock.calls[0][1].knownV4Pools?.[0]).toMatchObject({ key: custom.key, source: manager, reader });
    expect(result.discoveryComplete).toBe(true); expect(result.failures).toEqual([]);
  });
  it('still rejects an unconfigured manager before depth reads even when its hook is accepted', async () => {
    const custom = { ...pool(a, b, { ...generic, hooks: addr(77) }), poolManager: addr(99) };
    const f = fixture([custom]);
    const result = await createDirectoryDiscovery(f.config)(f.request, f.client);
    expect(f.readDepthBatch).not.toHaveBeenCalled();
    expect(f.discover.mock.calls[0][1].knownV4Pools).toEqual([]);
    expect(result.discoveryComplete).toBe(false);
    expect(result.failures).toEqual([expect.objectContaining({ source: addr(99), parameters: custom.poolId })]);
  });
  it('fetches only reached frontier directories and recovers a four-hop V4 bridge without expanding its outside neighbours', async () => {
    const mids = Array.from({ length: 6 }, (_, i) => addr(i + 3));
    const path = [pool(a, addr(3)), pool(addr(3), addr(4)), pool(addr(4), addr(8)), pool(addr(8), b)];
    const f = fixture([...path, ...mids.slice(1).map((coin) => pool(a, coin)), pool(addr(3), addr(50))]);
    const ids = new Set(path.map((p) => p.poolId));
    const read = vi.fn<DepthBatchReader>(async (_p, _s, requested) => [requested.map((id) => ids.has(id) ? 100n : 0n), requested.map((id) => ids.has(id) ? 1 : 0)]);
    f.readDepthBatch.mockImplementation(read);
    f.discover.mockImplementation((request, options) => discoverCandidatePools(request, read, options));
    const result = (await createDirectoryDiscovery(f.config).expand({ ...f.request, intermediates: [addr(4)], v2Sources: [], v3Sources: [] }, f.client,
      { ...f.empty, currencies: [a, b, ...mids] }))!;
    expect(result.hasRoute).toBe(true); expect(result.pools.map((p) => computeV4PoolId(p.key)).sort()).toEqual([...ids].sort());
    expect(result.currencies).not.toContain(addr(50));
    expect(f.load.mock.calls.map(([tokens]) => tokens)).toEqual([[a, b], [addr(3), addr(8)]]);
    expect(read.mock.calls.every(([protocol]) => protocol === 2)).toBe(true);
  });
  it('does not turn directory failure or a stale request into a fallback template search', async () => {
    const f = fixture(); f.load.mockRejectedValue(new Error('Directory failed'));
    await expect(createDirectoryDiscovery(f.config)(f.request, f.client)).rejects.toThrow('Directory failed');
    expect(f.find).not.toHaveBeenCalled(); expect(f.discover).not.toHaveBeenCalled();
    await expect(createDirectoryDiscovery(f.config)(f.request, f.client, { current: () => false })).rejects.toMatchObject({ name: 'AbortError' });
  });
  it('expands a missing special bridge on demand, reuses the endpoint HTTP cache and deduplicates pools', async () => {
    const special = { fee: 8388608, tickSpacing: 17, hooks: addr(76) };
    const path = [pool(a, addr(3), special), pool(addr(3), addr(4), special), pool(addr(4), b)];
    const f = fixture(path, [b]);
    const valid = new Set(path.map((p) => p.poolId));
    const readTogether = vi.fn<CombinedDepthReader>(async (jobs) => jobs.map(({ ids }) =>
      [ids.map((id) => valid.has(id) ? 100n : 0n), ids.map((id) => valid.has(id) ? 1 : 0)]));
    const direct = vi.fn<DepthBatchReader>(async () => { throw Error('Unexpected extra depth call'); });
    f.discover.mockImplementation((request, options) => discoverCandidatePools(request, direct, { ...options, readTogether }));
    const http = vi.fn<typeof fetch>(async (_url, init) => {
      const { tokens } = JSON.parse(String(init?.body)) as { tokens: Address[] };
      return new Response(JSON.stringify({ schemaVersion: 4, chainId: 4663, tokens, status: 'READY', coverageStatus: 'COMPLETE',
        finalizedBlock: 100, finalizedBlockHash: `0x${'11'.repeat(32)}`, datasetRevision: 1, nextCursor: null,
        pools: path.filter((p) => tokens.includes(p.key.currency0) || tokens.includes(p.key.currency1))
          .map((p) => ({ ...p.key, poolId: p.poolId, poolManager: p.poolManager, initializedBlock: 1, initializedBlockHash: p.initializedBlockHash })),
      }));
    });
    const discovery = createDirectoryDiscovery({ ...f.config, directory: new V4PoolDirectory(f.config.directory.config, http) });
    const request = { ...f.request, intermediates: [addr(4)], v2Sources: [], v3Sources: [] };
    const initial = await discovery(request, f.client);
    expect(initial.hasRoute).toBe(false);
    expect(http.mock.calls.map(([, init]) => JSON.parse(String(init?.body)).tokens)).toEqual([[a]]);
    expect(f.discover.mock.calls[0][1].resolveV4Pools).toBeUndefined();
    readTogether.mockClear();
    const result = (await discovery.expand(request, f.client, initial))!;
    expect(result.hasRoute).toBe(true); expect(result.pools.map((p) => computeV4PoolId(p.key)).sort()).toEqual([...valid].sort());
    expect(readTogether).not.toHaveBeenCalled(); expect(direct).not.toHaveBeenCalled(); expect(f.find).not.toHaveBeenCalled();
    const ids = f.readDepthBatch.mock.calls.flatMap(([, , ids]) => ids);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).not.toContain(pool(a, b, special).poolId);
    expect(http.mock.calls.map(([, init]) => JSON.parse(String(init?.body)).tokens)).toEqual([[a], [addr(4), addr(3)]]);
  });
  it('finds edges from an excluded anchor through ordinary neighbours without querying the anchor directory', async () => {
    const mids = Array.from({ length: 6 }, (_, i) => addr(i + 3));
    const path = [pool(a, addr(3)), pool(addr(3), addr(4)), pool(addr(4), addr(8)), pool(addr(8), b)];
    const f = fixture([...path, ...mids.map((coin) => pool(b, coin))], [a]);
    const ids = new Set(path.map((p) => p.poolId));
    const read: DepthBatchReader = async (_p, _s, requested) => [requested.map((id) => ids.has(id) ? 100n : 0n), requested.map((id) => ids.has(id) ? 1 : 0)];
    f.readDepthBatch.mockImplementation(read);
    f.discover.mockImplementation((request, options) => discoverCandidatePools(request, read, options));
    const result = (await createDirectoryDiscovery(f.config).expand({ ...f.request, intermediates: [addr(3), addr(4)], v2Sources: [], v3Sources: [] }, f.client,
      { ...f.empty, currencies: [a, b, ...mids] }))!;
    expect(result.hasRoute).toBe(true);
    expect(result.pools.map((p) => computeV4PoolId(p.key)).sort()).toEqual([...ids].sort());
    expect(f.load.mock.calls.every(([tokens]) => !tokens.includes(a))).toBe(true);
  });
  it('batches non-common frontier currencies in groups of 32 including hot currencies', async () => {
    const mids = Array.from({ length: 65 }, (_, i) => addr(i + 100));
    const hot = ROBINHOOD_HOT_TOKENS[0].address.toLowerCase() as Address;
    const f = fixture(mids.map((coin) => pool(a, coin)), [b]);
    f.discover.mockImplementation(async (_request, options) => {
      await options.resolveV4Pools?.([...mids, mids[0], b, hot], []);
      return f.empty;
    });
    await createDirectoryDiscovery(f.config).expand(f.request, f.client, { ...f.empty, currencies: [a, b, ...mids] });
    expect(f.load.mock.calls.map(([tokens]) => tokens)).toEqual([[a], mids.slice(0, 32), mids.slice(32, 64), [...mids.slice(64), hot]]);
  });
  it('does not repeat discovery when only excluded or endpoint currencies are available for expansion', async () => {
    const f = fixture([], [addr(3), addr(4)]);
    const discovery = createDirectoryDiscovery(f.config);
    expect(await discovery.expand(f.request, f.client, { ...f.empty, currencies: [a, b, addr(3), addr(4)] })).toBeUndefined();
    expect(f.load).not.toHaveBeenCalled(); expect(f.discover).not.toHaveBeenCalled();
    const excluded = fixture([], [a, b]);
    expect(await createDirectoryDiscovery(excluded.config).expand(excluded.request, excluded.client,
      { ...excluded.empty, currencies: [a, b, addr(3)] })).toBeUndefined();
    expect(excluded.load).not.toHaveBeenCalled(); expect(excluded.discover).not.toHaveBeenCalled();
  });
  it('filters missing and all zero-liquidity pools before currency expansion, retaining failed reads', async () => {
    const pools = [pool(a, addr(3)), pool(a, addr(4)), pool(a, addr(5), { ...generic, hooks: addr(76) }), pool(a, addr(6))];
    const f = fixture(pools);
    f.readDepthBatch.mockResolvedValue([[0n, 0n, 0n, 0n], [0, 2, 2, 3]]);
    await createDirectoryDiscovery(f.config)(f.request, f.client);
    expect(f.discover.mock.calls[0][0].intermediates).toEqual([addr(6)]);
    expect(f.readDepthBatch.mock.invocationCallOrder[0]).toBeLessThan(f.discover.mock.invocationCallOrder[0]);
    // Base currencies are still probed across all protocols even if their V4 pool is empty.
    f.request.intermediates = [addr(4)];
    await createDirectoryDiscovery(f.config)(f.request, f.client);
    expect(f.discover.mock.calls[1][0].intermediates).toContain(addr(4));
  });
  it('allows deferred counterpart directories without losing the original endpoints', async () => {
    const mids = Array.from({ length: 5 }, (_, i) => addr(i + 3));
    const f = fixture(mids.map((m) => pool(a, m)), [b]);
    const discovery = createDirectoryDiscovery(f.config);
    const initial = await discovery(f.request, f.client);
    expect(f.discover.mock.calls[0][0].intermediates).toEqual([]);
    await discovery.expand(f.request, f.client, initial);
    expect(f.discover.mock.calls[1][0]).toMatchObject({ tokenIn: a, tokenOut: b, maxHops: 4n, intermediates: mids });
    expect(f.load).toHaveBeenCalledTimes(1); expect(f.readDepthBatch).toHaveBeenCalledTimes(1);
  });
  it('does not reuse mutable pool state across independent amount requests', async () => {
    const f = fixture([pool(a, addr(3))]), discovery = createDirectoryDiscovery(f.config);
    await discovery(f.request, f.client);
    f.readDepthBatch.mockResolvedValue([[0n], [2]]);
    await discovery(f.request, f.client);
    expect(f.readDepthBatch).toHaveBeenCalledTimes(2);
    expect(f.discover.mock.calls[0][0].intermediates).toEqual([addr(3)]);
    expect(f.discover.mock.calls[1][0].intermediates).toEqual([]);
  });
  it('does not start other-protocol probing after failed or superseded prefilter reads', async () => {
    const f = fixture([pool(a, addr(3))]);
    f.readDepthBatch.mockRejectedValueOnce(Error('RPC failed'));
    await expect(createDirectoryDiscovery(f.config)(f.request, f.client)).rejects.toThrow('RPC failed');
    expect(f.discover).not.toHaveBeenCalled();
    const controller = new AbortController();
    f.readDepthBatch.mockImplementationOnce(async () => { controller.abort(); return [[100n], [1]]; });
    await expect(createDirectoryDiscovery(f.config)(f.request, f.client, { signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' });
    expect(f.discover).not.toHaveBeenCalled();
  });
});
