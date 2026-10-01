import { describe, expect, it, vi } from 'vitest';
import type { Address, Hex } from 'viem';
import { AggregatorClient } from '../../src/ecosystems/evm/domains/swap-aggregator/client';
import { discoverCandidatePools, type CombinedDepthReader, type DepthBatchReader, type DiscoveryOptions } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-discovery';
import { EMPTY_BOUNDARY } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import { computeV2PoolAddress, computeV3PoolAddress, computeV4PoolId, orderedTokens } from '../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import type { Boundary, Candidates, DiscoveryRequest } from '../../src/ecosystems/evm/domains/swap-aggregator/types';
import { createDirectoryDiscovery } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/directory-discovery';
import { V4PoolDirectory, type DirectoryPool } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-directory';
import { ROBINHOOD_HOT_TOKENS } from '../../src/ecosystems/evm/config/profiles/robinhood/tokens';

const addr = (n: number) => `0x${n.toString(16).padStart(40, '0')}` as Address;
const zero = addr(0), a = addr(1), b = addr(2), manager = addr(90), reader = addr(91);
const generic = { fee: 3000, tickSpacing: 60, hooks: zero };
const initHash = `0x${'11'.repeat(32)}` as Hex;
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
    directoryExcludedTokens: () => ROBINHOOD_HOT_TOKENS.map((token) => token.address),
    v4TemplatesForPair: () => [generic] };
  return { config, request, client, find, discover, load, empty, readDepthBatch };
}

describe('mode-owned unified directory depth discovery', () => {
  it('deduplicates all bridges but limits hot-only additions to V2/V3', async () => {
    const hot = ROBINHOOD_HOT_TOKENS.map((token) => token.address.toLowerCase() as Address);
    const bridge = addr(3);
    const f = fixture([pool(a, bridge), pool(a, hot[0])], [b]);
    await createDirectoryDiscovery({ ...f.config, v2V3Intermediates: () => [...hot, b, bridge, `0x${hot[0].slice(2).toUpperCase()}`] })(f.request, f.client);
    const [request, options] = f.discover.mock.calls[0];
    expect(new Set(request.intermediates)).toEqual(new Set([bridge, ...hot]));
    expect(request.intermediates).toHaveLength(hot.length + 1);
    expect(request.v2Sources).toEqual(f.request.v2Sources);
    expect(request.v3Sources).toEqual(f.request.v3Sources);
    expect(request.v4Sources).toEqual(f.request.v4Sources);
    expect(options.knownV4Pools).toHaveLength(2);
    expect(options.v4TemplatesForPair?.(request.v4Sources[0], a, hot[0])).toEqual([]);
    expect(options.v4TemplatesForPair?.(request.v4Sources[0], a, bridge)).toEqual([]);
    expect(options.v4TemplatesForPair?.(request.v4Sources[0], b, bridge)).toEqual([generic]);
    expect(options.v4TemplatesForPair?.(request.v4Sources[0], a, hot[1])).toEqual([]);
    expect(f.load.mock.calls.map(([tokens]) => tokens)).toEqual([[a]]);
  });
  it.each([false, true])('skips fundraising directories while keeping their pools returned by an ordinary endpoint (%s)', async (reverse) => {
    const bridge = addr(3), hot = ROBINHOOD_HOT_TOKENS[0].address.toLowerCase() as Address;
    const others = Array.from({ length: 10 }, (_, i) => pool(a, addr(100 + i)));
    const f = fixture([pool(a, bridge), pool(bridge, b), ...others], [b]);
    const request = { ...f.request, ...(reverse ? { tokenIn: b, tokenOut: a } : {}) };
    const discovery = createDirectoryDiscovery(f.config);
    const found = await discovery(request, f.client, { discoveryTokens: [bridge, bridge, b, hot] });
    expect(f.load.mock.calls.map(([tokens]) => tokens)).toEqual([[a]]);
    expect(f.discover.mock.calls[0][0].intermediates).toEqual([bridge, hot, ...others.map((p) => p.key.currency1)]);
    expect(f.discover.mock.calls[0][1].knownV4Pools).toHaveLength(11);
    expect(f.discover.mock.calls[0][1].v4TemplatesForPair?.(request.v4Sources[0], bridge, b)).toEqual([generic]);
    await discovery.expand(request, f.client, found);
    expect(f.load.mock.calls.slice(1).flatMap(([tokens]) => tokens)).not.toContain(bridge);
  });
  it('includes configured hot intermediates only for V2/V3 with common endpoints and no directory query', async () => {
    const hot = ROBINHOOD_HOT_TOKENS.map((token) => token.address.toLowerCase() as Address);
    const f = fixture([], [a, b]);
    await createDirectoryDiscovery({ ...f.config, v2V3Intermediates: () => [...hot, b] })(f.request, f.client);
    expect(f.discover.mock.calls[0][0].intermediates).toEqual([a, b, ...hot]);
    const templates = f.discover.mock.calls[0][1].v4TemplatesForPair!;
    expect(templates(f.request.v4Sources[0], a, b)).toEqual([generic]);
    expect(templates(f.request.v4Sources[0], a, hot[0])).toEqual([]);
    expect(f.load).not.toHaveBeenCalled();
  });
  it.each([false, true])('probes hot bridges on V2/V3 without generating V4 identities, with directory=%s', async (withDirectory) => {
    const hot = ROBINHOOD_HOT_TOKENS[0].address.toLowerCase() as Address;
    const f = fixture(withDirectory ? [pool(a, addr(3))] : [], withDirectory ? [b] : [a, b]);
    f.discover.mockImplementation((request, options) => discoverCandidatePools(request, f.readDepthBatch,
      { ...options, initCodeHashes: { [addr(93)]: initHash, [addr(94)]: initHash } }));
    const result = await createDirectoryDiscovery({ ...f.config, v2V3Intermediates: () => [hot] })(f.request, f.client);
    expect(result.hasRoute).toBe(true);
    const reads = (protocol: number) => f.readDepthBatch.mock.calls.filter(([p]) => p === protocol).flatMap(([, , ids]) => ids);
    expect(reads(0)).toContain(computeV2PoolAddress(addr(93), a, hot, initHash));
    expect(reads(1)).toContain(computeV3PoolAddress(addr(94), a, hot, 100, initHash));
    expect(reads(2)).not.toContain(pool(a, hot).poolId);
    expect(reads(2)).not.toContain(pool(b, hot).poolId);
    expect(result.pools.filter((p) => p.protocol === 2).every((p) => p.key.currency0 !== hot && p.key.currency1 !== hot)).toBe(true);
  });
  it('removes unsupported counterpart cross products before hashing while preserving all evidenced routes', async () => {
    const mids = Array.from({ length: 20 }, (_, i) => addr(i + 10));
    const pools = mids.flatMap((mid) => [pool(a, mid), pool(mid, b)]);
    const ids = new Set(pools.map((p) => p.poolId));
    const read: DepthBatchReader = async (protocol, _source, requested) => [requested.map((id) => protocol === 2 && ids.has(id) ? 100n : 0n),
      requested.map((id) => protocol === 2 && ids.has(id) ? 1 : 0)];
    const f = fixture(pools);
    f.readDepthBatch.mockImplementation(read);
    const initCodeHashes = { [addr(93)]: initHash, [addr(94)]: initHash };
    f.discover.mockImplementation((request, options) => discoverCandidatePools(request, f.readDepthBatch, { ...options, initCodeHashes }));
    const result = await createDirectoryDiscovery(f.config)(f.request, f.client);
    const [request, options] = f.discover.mock.calls[0];
    const baselineRead = vi.fn(read);
    const baseline = await discoverCandidatePools(request, baselineRead, { ...options, initCodeHashes, poolReads: undefined,
      pairAllowed: undefined, pairCurrencies: undefined, v2V3Currencies: undefined, v2V3PairAllowed: undefined, v4TemplatesForPair: f.config.v4TemplatesForPair });
    const previousScope = vi.fn(options.pairAllowed!), directScope = vi.fn(options.pairAllowed!);
    const previousRead = vi.fn(read), directRead = vi.fn(read);
    const previous = await discoverCandidatePools(request, previousRead, { ...options, initCodeHashes, poolReads: undefined,
      pairAllowed: previousScope, pairCurrencies: undefined });
    const direct = await discoverCandidatePools(request, directRead, { ...options, initCodeHashes, poolReads: undefined, pairAllowed: directScope });
    expect(direct).toEqual(previous);
    expect(directRead.mock.calls).toEqual(previousRead.mock.calls);
    expect(directScope.mock.calls.length).toBeLessThan(previousScope.mock.calls.length);
    expect(result.hasRoute).toBe(true);
    expect(new Set(result.pools.map((p) => computeV4PoolId(p.key)))).toEqual(new Set(baseline.pools.map((p) => computeV4PoolId(p.key))));
    expect(options.pairAllowed?.(mids[0], mids[1])).toBe(false);
    expect(options.pairAllowed?.(a, mids[0])).toBe(true);
    expect(f.readDepthBatch.mock.calls.flatMap(([, , ids]) => ids)).toHaveLength(43);
    expect(baselineRead.mock.calls.flatMap(([, , ids]) => ids)).toHaveLength(924);
  });
  it.each([false, true])('admits an ordinary cross-pair only after its exact pool is resolved (compact=%s)', async (compact) => {
    const x = addr(3), y = addr(4);
    const path = [pool(a, x), pool(x, y, { ...generic, hooks: addr(77) }), pool(y, b)];
    const ids = new Set(path.map((p) => p.poolId));
    const f = fixture(path);
    f.readDepthBatch.mockImplementation(async (_protocol, _source, requested) => [requested.map((id) => ids.has(id) ? 100n : 0n), requested.map((id) => ids.has(id) ? 1 : 0)]);
    const readTogether: CombinedDepthReader = (jobs) => Promise.all(jobs.map((job) => f.readDepthBatch(job.protocol, job.source, job.ids)));
    f.discover.mockImplementation((request, options) => discoverCandidatePools(request, f.readDepthBatch, { ...options, ...(compact ? { readTogether } : {}) }));
    const discovery = createDirectoryDiscovery(f.config);
    const request = { ...f.request, v2Sources: [], v3Sources: [] };
    const initial = await discovery(request, f.client);
    expect(initial.hasRoute).toBe(false);
    expect(f.discover.mock.calls[0][1].pairAllowed?.(x, y)).toBe(false);
    const expanded = await discovery.expand(request, f.client, initial);
    expect(expanded?.hasRoute).toBe(true);
    expect(f.discover.mock.calls[1][1].pairAllowed?.(x, y)).toBe(true);
    expect(f.discover.mock.calls[1][1].v4TemplatesForPair?.(request.v4Sources[0], x, y)).toEqual([]);
    expect(new Set(expanded?.pools.map((p) => computeV4PoolId(p.key)))).toEqual(ids);
    expect(f.load.mock.calls.map(([tokens]) => tokens)).toEqual([[a, b], compact ? [x, y] : [x]]);
  });
  it.each(['first', 'last'] as const)('excludes fundraising counterparts from pairing with the fixed %s endpoint before depth reads', async (position) => {
    for (const internalMarket of [false, true]) {
      const raised = addr(3), parent = addr(4);
      const fixed = pool(a, raised, { ...generic, hooks: addr(77) });
      const wrongMarket = pool(a, raised), wrongParent = pool(a, parent);
      const f = fixture([fixed, wrongMarket, wrongParent, pool(raised, parent), pool(parent, b)], [b]);
      f.discover.mockImplementation((request, options) => discoverCandidatePools(request, f.readDepthBatch,
        { ...options, initCodeHashes: { [addr(93)]: initHash, [addr(94)]: initHash } }));
      const boundary: Boundary = { ...EMPTY_BOUNDARY, enabled: true, internalMarket,
        tokenIn: position === 'first' ? a : raised, tokenOut: position === 'first' ? raised : a,
        adapter: addr(80), data: '0x01',
        pool: { protocol: 2, source: manager, reader, pool: zero, sourceIndex: 0n, key: fixed.key } };
      const discovery = createDirectoryDiscovery(f.config);
      const request = { ...f.request, tokenIn: position === 'first' ? a : b, tokenOut: position === 'first' ? b : a };
      const options = { boundaries: { [position]: boundary }, discoveryTokens: [raised] };
      const result = await discovery(request, f.client, options);
      expect(result.hasRoute).toBe(true);
      expect(result[position]).toEqual(boundary);
      expect(result.currencies).not.toContain(parent);
      expect(await discovery.expand(request, f.client, result, options)).toBeUndefined();
      expect(f.load).not.toHaveBeenCalled();
      const reads = (protocol: number) => f.readDepthBatch.mock.calls.filter(([p]) => p === protocol).flatMap(([, , ids]) => ids);
      expect(reads(2)).not.toContain(wrongMarket.poolId);
      expect(reads(2)).not.toContain(wrongParent.poolId);
      expect(reads(0)).not.toContain(computeV2PoolAddress(addr(93), a, parent, initHash));
      expect(reads(1)).not.toContain(computeV3PoolAddress(addr(94), a, parent, 100, initHash));
      for (const other of [raised, b]) {
        expect(reads(0)).not.toContain(computeV2PoolAddress(addr(93), other, parent, initHash));
        for (const fee of [100, 500]) expect(reads(1)).not.toContain(computeV3PoolAddress(addr(94), other, parent, fee, initHash));
      }
      expect(reads(0)).toContain(computeV2PoolAddress(addr(93), raised, b, initHash));
      expect(reads(1)).toContain(computeV3PoolAddress(addr(94), raised, b, 100, initHash));
      expect(reads(2).includes(fixed.poolId)).toBe(!internalMarket);
      expect(result.pools.some((p) => p.key.currency0 === parent || p.key.currency1 === parent)).toBe(false);
    }
  });
  it.each([false, true])('connects fundraising currencies only through common templates in both discovery phases (compact=%s)', async (compact) => {
    const raised = addr(3), parent = addr(4), common = addr(5);
    const path = [pool(raised, common)];
    const special = { ...generic, hooks: addr(77) };
    const f = fixture([...path, pool(raised, parent), pool(raised, common, special)], [common]);
    const last: Boundary = { ...EMPTY_BOUNDARY, enabled: true, internalMarket: true,
      tokenIn: raised, tokenOut: b, adapter: addr(80), data: '0x01' };
    const v4Ids = new Set(path.map((p) => p.poolId));
    const supportedV2 = computeV2PoolAddress(addr(93), a, common, initHash);
    f.readDepthBatch.mockImplementation(async (protocol, _source, ids) => {
      const valid = (id: Hex) => protocol === 2 ? v4Ids.has(id) : protocol === 0 && id === supportedV2;
      return [ids.map((id) => valid(id) ? 100n : 0n), ids.map((id) => valid(id) ? 1 : 0)];
    });
    const readTogether: CombinedDepthReader = (jobs) => Promise.all(jobs.map((job) => f.readDepthBatch(job.protocol, job.source, job.ids)));
    f.discover.mockImplementation((request, options) => discoverCandidatePools(request, f.readDepthBatch,
      { ...options, initCodeHashes: { [addr(93)]: initHash, [addr(94)]: initHash }, ...(compact ? { readTogether } : {}) }));
    const discovery = createDirectoryDiscovery({ ...f.config, v4TemplatesForPair: () => [generic, special] });
    // Boundary fundraising currencies are protected even without discoveryTokens.
    const result = await discovery(f.request, f.client, { boundaries: { last } });
    const expanded = await discovery.expand(f.request, f.client, result, { boundaries: { last } });
    expect(expanded?.hasRoute).toBe(true);
    expect(f.load.mock.calls.map(([tokens]) => tokens)).toEqual([[a]]);
    expect(result.currencies).not.toContain(parent);
    expect(expanded?.pools.filter((p) => p.protocol === 2).map((p) => computeV4PoolId(p.key)).sort()).toEqual([...v4Ids].sort());
    const reads = (protocol: number) => f.readDepthBatch.mock.calls.filter(([p]) => p === protocol).flatMap(([, , ids]) => ids);
    for (const other of [a, raised, common]) {
      expect(reads(0)).not.toContain(computeV2PoolAddress(addr(93), parent, other, initHash));
      for (const fee of [100, 500]) expect(reads(1)).not.toContain(computeV3PoolAddress(addr(94), parent, other, fee, initHash));
    }
    expect(reads(0)).toContain(supportedV2);
    expect(reads(0)).toContain(computeV2PoolAddress(addr(93), common, raised, initHash));
    expect(reads(2)).not.toContain(pool(raised, common, special).poolId);
    expect(reads(0)).not.toContain(computeV2PoolAddress(addr(93), a, raised, initHash));
  });
  it('keeps V4 directory counterparts out of V2/V3 probes while retaining explicit intermediates', async () => {
    const raised = addr(3), parent = addr(4), ordinary = addr(5), explicit = addr(6);
    const observed = pool(a, raised, { fee: 50000, tickSpacing: 500, hooks: zero });
    const f = fixture([pool(raised, parent), pool(raised, ordinary), pool(a, ordinary), pool(raised, explicit), observed]);
    f.discover.mockImplementation((request, options) => discoverCandidatePools(request, f.readDepthBatch,
      { ...options, initCodeHashes: { [addr(93)]: initHash, [addr(94)]: initHash } }));
    const request = { ...f.request, intermediates: [explicit] };
    await createDirectoryDiscovery(f.config)(request, f.client, { discoveryTokens: [raised] });
    const reads = (protocol: number) => f.readDepthBatch.mock.calls.filter(([p]) => p === protocol).flatMap(([, , ids]) => ids);
    expect(reads(0)).not.toContain(computeV2PoolAddress(addr(93), raised, parent, initHash));
    expect(reads(1)).not.toContain(computeV3PoolAddress(addr(94), raised, parent, 100, initHash));
    expect(reads(0)).not.toContain(computeV2PoolAddress(addr(93), a, ordinary, initHash));
    expect(reads(1)).not.toContain(computeV3PoolAddress(addr(94), a, ordinary, 100, initHash));
    expect(reads(2)).toContain(pool(a, ordinary).poolId);
    for (const token of [explicit]) {
      expect(reads(0)).toContain(computeV2PoolAddress(addr(93), a, token, initHash));
      expect(reads(1)).toContain(computeV3PoolAddress(addr(94), a, token, 100, initHash));
      expect(reads(0)).not.toContain(computeV2PoolAddress(addr(93), raised, token, initHash));
      expect(reads(1)).not.toContain(computeV3PoolAddress(addr(94), raised, token, 100, initHash));
    }
    expect(reads(2)).not.toContain(pool(raised, parent).poolId);
    expect(reads(2)).toContain(observed.poolId);
    expect(f.load.mock.calls.map(([tokens]) => tokens)).toEqual([[a, b]]);
  });
  it('connects two fixed curve legs through a common currency without directory requests', async () => {
    const raisedIn = addr(3), raisedOut = addr(4), parent = addr(5);
    const path = [pool(raisedIn, parent), pool(parent, raisedOut)];
    const invalid = [pool(a, raisedIn), pool(b, raisedOut), pool(a, parent), pool(b, parent)];
    const f = fixture([...path, ...invalid], [parent]);
    const first: Boundary = { ...EMPTY_BOUNDARY, enabled: true, internalMarket: true, tokenIn: a, tokenOut: raisedIn, adapter: addr(80), data: '0x01' };
    const last: Boundary = { ...first, tokenIn: raisedOut, tokenOut: b };
    const validIds = new Set(path.map((p) => p.poolId));
    f.readDepthBatch.mockImplementation(async (_protocol, _source, ids) => [ids.map((id) => validIds.has(id) ? 100n : 0n), ids.map((id) => validIds.has(id) ? 1 : 0)]);
    f.discover.mockImplementation((request, options) => discoverCandidatePools(request, f.readDepthBatch, options));
    const result = await createDirectoryDiscovery(f.config)({ ...f.request, v2Sources: [], v3Sources: [] }, f.client,
      { boundaries: { first, last }, discoveryTokens: [raisedIn, raisedOut] });
    expect(result.hasRoute).toBe(true);
    expect(new Set(result.pools.map((p) => computeV4PoolId(p.key)))).toEqual(validIds);
    expect(f.load).not.toHaveBeenCalled();
    const readIds = f.readDepthBatch.mock.calls.flatMap(([, , ids]) => ids);
    expect(invalid.every((p) => !readIds.includes(p.poolId))).toBe(true);
  });
  it.each([false, true])('uses templates for a hot/common pair without querying either directory (%s)', async (reverse) => {
    const hot = ROBINHOOD_HOT_TOKENS[0].address.toLowerCase() as Address;
    const f = fixture([pool(hot, b)], [b]);
    const request = { ...f.request, tokenIn: reverse ? b : hot, tokenOut: reverse ? hot : b };
    await createDirectoryDiscovery(f.config)(request, f.client);
    expect(f.load).not.toHaveBeenCalled();
    expect(f.readDepthBatch).not.toHaveBeenCalled();
    expect(f.discover.mock.calls[0][0]).toMatchObject({ tokenIn: request.tokenIn, tokenOut: request.tokenOut, intermediates: [b] });
    expect(f.discover.mock.calls[0][1].v4TemplatesForPair?.(request.v4Sources[0], hot, b)).toEqual([generic]);
  });
  it('skips both hot endpoints without adding the whole hot list as intermediates or expanding directories', async () => {
    const [first, second] = ROBINHOOD_HOT_TOKENS.slice(0, 2).map((token) => token.address.toLowerCase() as Address);
    const f = fixture([pool(first, second)]);
    const discovery = createDirectoryDiscovery(f.config);
    const request = { ...f.request, tokenIn: first, tokenOut: second };
    await discovery(request, f.client);
    expect(await discovery.expand(request, f.client, { ...f.empty, currencies: [first, second, a] })).toBeUndefined();
    expect(f.load).not.toHaveBeenCalled();
    expect(f.discover.mock.calls[0][0].intermediates).toEqual([]);
  });
  it.each([false, true])('queries only the ordinary side and retains returned ordinary/hot pools (%s)', async (reverse) => {
    const hot = ROBINHOOD_HOT_TOKENS[0].address.toLowerCase() as Address;
    const f = fixture([pool(a, hot)], [b]);
    const request = { ...f.request, tokenIn: reverse ? hot : a, tokenOut: reverse ? a : hot };
    await createDirectoryDiscovery(f.config)(request, f.client);
    expect(f.load.mock.calls.map(([tokens]) => tokens)).toEqual([[a]]);
    expect(f.discover.mock.calls[0][1].knownV4Pools).toHaveLength(1);
    expect(f.discover.mock.calls[0][0]).toMatchObject({ tokenIn: request.tokenIn, tokenOut: request.tokenOut, intermediates: [b] });
  });
  it.each(['first', 'last'] as const)('preserves the zero-liquidity custom Hook on a fixed %s leg', async (position) => {
    const custom = pool(position === 'first' ? a : b, addr(3), { ...generic, hooks: addr(77) });
    const f = fixture([custom], [position === 'first' ? b : a]);
    f.readDepthBatch.mockImplementation(async (_protocol, _source, ids) =>
      [ids.map((id) => id === custom.poolId ? 0n : 100n), ids.map((id) => id === custom.poolId ? 2 : 1)]);
    f.discover.mockImplementation((request, options) => discoverCandidatePools(request, f.readDepthBatch, options));
    const boundary: Boundary = { ...EMPTY_BOUNDARY, enabled: true,
      tokenIn: position === 'first' ? a : addr(3), tokenOut: position === 'first' ? addr(3) : b,
      pool: { protocol: 2, source: manager, reader, pool: zero, sourceIndex: 0n, key: custom.key } };
    const result = await createDirectoryDiscovery({ ...f.config, boundaries: () => ({ [position]: boundary }) })(
      { ...f.request, v2Sources: [], v3Sources: [] }, f.client);
    const [, options] = f.discover.mock.calls[0];
    expect(result.currencies).toContain(addr(3));
    expect(options[position]).toEqual(boundary);
    expect(f.load).not.toHaveBeenCalled();
    expect(result.hasRoute).toBe(true);
    const index = result.pools.findIndex((p) => computeV4PoolId(p.key) === custom.poolId);
    expect(index).toBeGreaterThanOrEqual(0);
    expect(result.depthStates[index]).toBe(2);
  });
  it('keeps native/wrapped fundraising connectors without querying fundraising or common directories', async () => {
    const raised = addr(3), weth = addr(80), unrelated = addr(81);
    const f = fixture([pool(raised, unrelated)], [a]);
    const last: Boundary = { ...EMPTY_BOUNDARY, enabled: true, internalMarket: true,
      tokenIn: raised, tokenOut: b, adapter: addr(82), data: '0x01' };
    f.discover.mockImplementation((request, options) => discoverCandidatePools(request, f.readDepthBatch, options));
    const discovery = createDirectoryDiscovery(f.config);
    const request = { ...f.request, wrappedNative: weth, v2Sources: [], v3Sources: [] };
    const result = await discovery(request, f.client, { boundaries: { last } });
    expect(result.hasRoute).toBe(true);
    expect(result.currencies).toEqual(expect.arrayContaining([zero, weth, raised]));
    expect(result.currencies).not.toContain(unrelated);
    const ids = f.readDepthBatch.mock.calls.flatMap(([, , ids]) => ids);
    expect(ids).toEqual(expect.arrayContaining([pool(zero, raised).poolId, pool(weth, raised).poolId]));
    expect(await discovery.expand(request, f.client, result, { boundaries: { last } })).toBeUndefined();
    expect(f.load).not.toHaveBeenCalled();
  });
  it('keeps ordinary probes when the fundraising currency is already common', async () => {
    const f = fixture([], [a]);
    f.discover.mockImplementation((request, options) => discoverCandidatePools(request, f.readDepthBatch,
      { ...options, initCodeHashes: { [addr(93)]: initHash, [addr(94)]: initHash } }));
    const result = await createDirectoryDiscovery(f.config)(f.request, f.client, { discoveryTokens: [a] });
    expect(result.hasRoute).toBe(true);
    expect(f.load.mock.calls.map(([tokens]) => tokens)).toEqual([[b]]);
    expect(f.readDepthBatch.mock.calls.filter(([p]) => p === 0).flatMap(([, , ids]) => ids))
      .toContain(computeV2PoolAddress(addr(93), a, b, initHash));
  });
  it.each([[a, b], [b, a]])('skips the backend for a common pair and keeps built-in templates and real endpoints', async (tokenIn, tokenOut) => {
    const f = fixture([], [a, b, addr(9)]);
    const first = { ...EMPTY_BOUNDARY, enabled: true, tokenIn, tokenOut: addr(9) };
    const request = { ...f.request, tokenIn, tokenOut };
    await createDirectoryDiscovery({ ...f.config, boundaries: () => ({ first }) })(request, f.client);
    expect(f.load).not.toHaveBeenCalled(); expect(f.find).not.toHaveBeenCalled();
    expect(f.readDepthBatch).not.toHaveBeenCalled();
    const [found, options] = f.discover.mock.calls[0];
    expect(found.tokenIn).toBe(tokenIn); expect(found.tokenOut).toBe(tokenOut);
    expect(found.v4Sources).toEqual(request.v4Sources); expect(options.first).toEqual(first);
    expect(options.knownV4Pools).toBeUndefined(); expect(options.resolveV4Pools).toBeUndefined();
    expect(found.intermediates).toEqual([a, b, addr(9)]);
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
    expect(f.discover.mock.calls[0][0].intermediates).toEqual([addr(5), addr(6), addr(7), addr(3), addr(4)]);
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
    expect(f.discover.mock.calls[0][0].intermediates).toEqual(mids);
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
    expect(f.discover.mock.calls[0][0].intermediates).toEqual([weth, ...mids]);
    await discovery.expand(request, f.client, initial);
    expect(f.discover.mock.calls[1][0].intermediates).toEqual([weth, ...mids]);
    expect(f.discover.mock.calls[1][0].intermediates).not.toContain(unrelated);
  });
  it('keeps custom hooks alongside fixed legs and their linking currencies without a hook registry', async () => {
    const custom = pool(a, addr(3), { ...generic, hooks: addr(77) });
    const fixed = pool(b, addr(5));
    const f = fixture([custom, fixed], [addr(3)]);
    const last: Boundary = { ...EMPTY_BOUNDARY, enabled: true, tokenIn: addr(5), tokenOut: b,
      pool: { protocol: 2, source: manager, reader, pool: zero, sourceIndex: 0n, key: fixed.key } };
    const result = await createDirectoryDiscovery({ ...f.config, boundaries: () => ({ last }) })(f.request, f.client);
    expect(f.discover.mock.calls[0][1].last).toEqual(last);
    expect(f.discover.mock.calls[0][0].intermediates).toContain(addr(5));
    expect(f.discover.mock.calls[0][1].knownV4Pools).toHaveLength(1);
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
    const initialTemplateIds = readTogether.mock.calls.flatMap(([jobs]) => jobs.flatMap((job) => job.ids));
    readTogether.mockClear();
    const result = (await discovery.expand(request, f.client, initial))!;
    expect(result.hasRoute).toBe(true); expect(result.pools.map((p) => computeV4PoolId(p.key)).sort()).toEqual([...valid].sort());
    expect(readTogether).toHaveBeenCalledOnce(); expect(direct).not.toHaveBeenCalled(); expect(f.find).not.toHaveBeenCalled();
    const ids = [...initialTemplateIds, ...readTogether.mock.calls.flatMap(([jobs]) => jobs.flatMap((job) => job.ids)),
      ...f.readDepthBatch.mock.calls.flatMap(([, , ids]) => ids)];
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
  it('loads frontier batches sequentially in groups of 32 while excluding hot currencies', async () => {
    const mids = Array.from({ length: 65 }, (_, i) => addr(i + 100));
    const hot = ROBINHOOD_HOT_TOKENS[0].address.toLowerCase() as Address;
    const f = fixture(mids.map((coin) => pool(a, coin)), [b]);
    let running = 0, maximum = 0;
    const load = f.load.getMockImplementation()!;
    f.load.mockImplementation(async (...args) => {
      running++;maximum = Math.max(maximum, running);
      try { return await load(...args); } finally { running--; }
    });
    f.discover.mockImplementation(async (_request, options) => {
      await options.resolveV4Pools?.([...mids, mids[0], b, hot], []);
      return f.empty;
    });
    await createDirectoryDiscovery(f.config).expand(f.request, f.client, { ...f.empty, currencies: [a, b, ...mids] });
    expect(f.load.mock.calls.map(([tokens]) => tokens)).toEqual([[a], mids.slice(0, 32), mids.slice(32, 64), mids.slice(64)]);
    expect(maximum).toBe(1);
  });
  it('does not repeat discovery when both endpoints are excluded', async () => {
    const excluded = fixture([], [a, b]);
    expect(await createDirectoryDiscovery(excluded.config).expand(excluded.request, excluded.client,
      { ...excluded.empty, currencies: [a, b, addr(3)] })).toBeUndefined();
    expect(excluded.load).not.toHaveBeenCalled(); expect(excluded.discover).not.toHaveBeenCalled();
  });
  it.each([false, true])('recovers an unindexed pool through template fallback, including an empty directory (%s)', async (empty) => {
    const exact = pool(a, b, { ...generic, hooks: addr(76) });
    const f = fixture(empty ? [] : [exact], [b]);
    const valid = pool(a, b).poolId;
    f.readDepthBatch.mockImplementation(async (_protocol, _source, ids) =>
      [ids.map((id) => id === valid ? 100n : 0n), ids.map((id) => id === valid ? 1 : 0)]);
    f.discover.mockImplementation((request, options) => discoverCandidatePools(request, f.readDepthBatch, options));
    const discovery = createDirectoryDiscovery(f.config);
    const request = { ...f.request, v2Sources: [], v3Sources: [] };
    const initial = await discovery(request, f.client);
    expect(initial.hasRoute).toBe(false);
    expect(f.readDepthBatch.mock.calls.flatMap(([, , ids]) => ids)).not.toContain(valid);
    const expanded = await discovery.expand(request, f.client, initial);
    expect(expanded?.hasRoute).toBe(true);
    expect(expanded?.pools.map((p) => computeV4PoolId(p.key))).toEqual([valid]);
    expect(f.load.mock.calls.map(([tokens]) => tokens)).toEqual([[a]]);
    const reads = f.readDepthBatch.mock.calls.flatMap(([, , ids]) => ids);
    expect(new Set(reads).size).toBe(reads.length);
  });
  it('reads exact pools once and only probes templates on pairs without complete directory coverage', async () => {
    const counterpart = addr(3), common = addr(4);
    const exact = pool(a, counterpart, { ...generic, hooks: addr(76) });
    const f = fixture([exact], [b, common]);
    f.discover.mockImplementation((request, options) => discoverCandidatePools(request, f.readDepthBatch, options));
    await createDirectoryDiscovery(f.config)({ ...f.request, v2Sources: [], v3Sources: [] }, f.client);
    const reads = f.readDepthBatch.mock.calls.flatMap(([, , ids]) => ids);
    expect(reads.filter((id) => id === exact.poolId)).toHaveLength(1);
    expect(reads).not.toContain(pool(a, counterpart).poolId);
    expect(reads).not.toContain(pool(a, b).poolId);
    expect(reads).toContain(pool(b, common).poolId);
    expect(reads).toContain(pool(b, counterpart).poolId);
    expect(f.load.mock.calls.map(([tokens]) => tokens)).toEqual([[a]]);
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
    expect(f.discover.mock.calls[0][0].intermediates).toEqual(mids);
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
