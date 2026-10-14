import { describe, expect, it, vi } from 'vitest';
import type { Address } from 'viem';
import { computeV4PoolId } from '../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import { PoolSourceEngine } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/engine';
import { SourceHttp, runProvider } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/providers';
import { parseTransitPools, transitSample } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/transit';
import { subgraphSources } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/subgraph/config';
import { parseSubgraphPools, subgraphQuery } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/subgraph/provider';
import { makeSourceRequest } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/source-discovery';
import { createDiscoveryRequest } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import type { PoolSourceEvent, SourceProfile } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/types';

const a = (n: number) => `0x${n.toString(16).padStart(40, '0')}` as Address;
// Generic schema/engine fixtures stay independent of BSC's enabled upstreams.
const graphs = subgraphSources(42161, 'https://proxy.test').map((s) => ({ ...s, chainId: 56 }));
const profile: SourceProfile = { chainId: 56, revision: 'test', common: [a(2)], hot: [a(5)], wrappedNative: a(9),
  networks: {}, managers: [graphs[2].manager!], lightMs: 10, timeoutMs: 100, cacheMs: 30000,
  subgraphs: graphs, transit: { endpoint: 'https://proxy.test/pools/quote' }, tokenDecimals: { [a(2)]: 6, [a(3)]: 18 } };
const request = { chainId: 56, tokenIn: a(2), tokenOut: a(3) };
const sample = transitSample(request, profile)!;
const key = { currency0: a(2), currency1: a(3), fee: 0x800000, tickSpacing: 60, hooks: a(7) };
const v4 = { id: computeV4PoolId(key), protocol: 2, token0: a(2), token1: a(3), manager: graphs[2].manager, key };
const v2 = { id: a(8), protocol: 0, token0: a(2), token1: a(3), factory: a(10) };
const transit = (pools: unknown[] = [v4, v2], overrides = {}) => JSON.stringify({ schemaVersion: 1, chainId: 56,
  tokenIn: a(2), tokenOut: a(3), status: 'ready', coverage: 'partial', pools, skipped: 0, ...overrides });
const graph = (rows: unknown[]) => JSON.stringify({ data: { _meta: { hasIndexingErrors: false, block: { timestamp: 1 } }, endpoint0: rows, direct: [], common: [] } });

describe('Transit metadata source', () => {
  it('publishes connected sources without waiting for a pending preferred API; full still includes it', async () => {
    let finish!: (response: Response) => void;
    const fetcher = vi.fn<typeof fetch>(async (url) => String(url).includes('/pools/quote')
      ? new Promise<Response>((resolve) => { finish = resolve; })
      : new Response(graph([{ id: a(18), token0: { id: a(2) }, token1: { id: a(3) }, reserveUSD: '20' }])));
    const engine = new PoolSourceEngine(new SourceHttp(fetcher)), light = vi.fn();
    try {
      const configured = { ...profile, lightMs: 1000, timeoutMs: 2000, subgraphs: [graphs[0]] };
      const full = new Promise<PoolSourceEvent>((resolve) => engine.subscribe({ ...request, type: 'full' }, configured, resolve));
      engine.subscribe({ ...request, type: 'light' }, configured, light);
      await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
      await vi.waitFor(() => expect(light).toHaveBeenCalledOnce());
      expect(light.mock.calls[0][0].sources.find((s: { source: string }) => s.source === 'transit').status).toBe('pending');
      expect(light.mock.calls[0][0].pools.every((p: { sources: string[] }) => p.sources.includes('subgraph'))).toBe(true);
      finish(new Response(transit()));
      const done = await full;
      expect(light).toHaveBeenCalledOnce();expect(done.pools.some((p) => p.sources.includes('transit'))).toBe(true);
      expect(done.pools.some((p) => p.sources.includes('subgraph'))).toBe(true);
      expect(fetcher).toHaveBeenCalledTimes(2);
    } finally { engine.dispose(); }
  });
  it('keeps verified dynamic keys, deduplicates and strips execution data without inventing depth', () => {
    const pools = parseTransitPools(transit([{ ...v4, spender: a(99), hookData: '0xbeef', amountOut: '999' }, v4, v2]), sample, profile);
    expect(pools).toHaveLength(2);
    const pool = pools.find((p) => p.protocol === 2)!;expect(pool.key).toEqual(key);expect(pool.observations).toEqual([]);
    expect(pool).not.toHaveProperty('spender');expect(pool).not.toHaveProperty('hookData');expect(pool).not.toHaveProperty('amountOut');
    expect(pool.sources).toEqual(['transit']);
  });
  it('rejects wrong envelopes and forged identity; incomplete V4 keys remain unresolved', () => {
    for (const overrides of [{ chainId: 1 }, { tokenOut: a(7) }, { schemaVersion: 2 }, { status: 'failed' }, { coverage: 'complete' }])
      expect(() => parseTransitPools(transit([], overrides), sample, profile)).toThrow('INVALID_TRANSIT_RESPONSE');
    expect(parseTransitPools(transit([{ ...v4, key: { ...key, fee: 500 } }, { ...v4, manager: a(10) }]), sample, profile)).toEqual([]);
    const missing = parseTransitPools(transit([{ ...v4, key: undefined }]), sample, profile);
    expect(missing).toHaveLength(1);expect(missing[0].key).toBeUndefined();
  });
  it('uses ordinary funding endpoints and known precision without inventing decimals or user amounts', () => {
    const funding = { ...request, tokenOut: a(11), marketContext: { input: a(2), output: a(3), blocked: [a(11)], fundraising: [a(3)], fixedHops: 1 } };
    expect(transitSample(funding, profile)).toEqual({ tokenIn: a(2), tokenOut: a(3), decimalsIn: 6, decimalsOut: 18, amountIn: '1000000' });
    expect(transitSample({ ...request, tokenOut: a(4) }, profile)).toBeUndefined();
    expect(transitSample({ ...request, tokenDecimals: { [a(2)]: 0 } }, profile)?.amountIn).toBe('1');
    expect(transitSample(request, { ...profile, transit: { ...profile.transit!, sampleAmounts: { [a(2)]: '9007199254740993001' } } })?.amountIn).toBe('9007199254740993001');
    const prepared = makeSourceRequest(createDiscoveryRequest(4663, a(2), a(3)), 4663,
      { current: () => true, tokenDecimals: { [a(2)]: 6, [a(3)]: 9 } });
    expect(prepared.tokenDecimals).toEqual({ [a(2)]: 6, [a(3)]: 9 });
  });
  it('shares one sampling HTTP across light/full and cached resubscriptions; makes no legacy request', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => new Response(transit()));
    const engine = new PoolSourceEngine(new SourceHttp(fetcher));
    const p = { ...profile, subgraphs: [] };
    try {
      const events = await Promise.all(['light', 'full'].map((type) => new Promise<PoolSourceEvent>((resolve) =>
        engine.subscribe({ ...request, type: type as 'light' | 'full' }, p, resolve))));
      await new Promise<PoolSourceEvent>((resolve) => engine.subscribe({ ...request, type: 'full' }, p, resolve));
      expect(fetcher).toHaveBeenCalledOnce();expect(events.every((e) => e.pools.length === 2 && e.coverage === 'partial')).toBe(true);
      const url = new URL(String(fetcher.mock.calls[0][0]));expect(url.pathname).toBe('/pools/quote');
      expect(Object.fromEntries(url.searchParams)).toEqual({ chainId: '56', tokenIn: a(2), tokenOut: a(3), decimalsIn: '6', decimalsOut: '18', amountIn: '1000000' });
      expect(events[1].sources.some((s) => String(s.source) === 'directory')).toBe(false);
    } finally { engine.dispose(); }
  });
});

describe('independent subgraph provider', () => {
  it('configures only enabled graphs without client authentication', () => {
    const sources = [1, 56, 8453, 42161].flatMap((chain) => subgraphSources(chain));
    expect(sources).toHaveLength(12);expect(subgraphSources(4663)).toEqual([]);
    expect(subgraphSources(56).map((s) => s.protocol)).toEqual([1, 2, 5]);
    expect(sources.every((s) => /^https:\/\/api.muskswap.club\/graph\/\w+\/(?:v[234]|pancake-v[23]|infinity-(?:cl|bin))$/.test(s.endpoint))).toBe(true);
  });
  it('batches endpoint/direct/common pools; bounds common and hot queries instead of expanding the whole market', () => {
    const q = subgraphQuery({ ...request, tokenOut: a(5) }, profile, graphs[0]);
    expect(q).toContain('common0:pairs(first:8');expect(q).not.toContain('skip:');expect(q).not.toContain('or:');
    expect(q).toContain(`token0:"${a(2)}",token1:"${a(5)}"`);expect(q).not.toContain('endpoint');
    const ordinary = subgraphQuery(request, profile, graphs[0]);
    expect(ordinary).toContain(`token0:"${a(3)}"`);expect(ordinary).toContain(`token1:"${a(3)}"`);
  });
  it('accepts V2 reserves, V3 fees and V4 current-fee schemas only when dynamic PoolId matches', () => {
    const base = { id: a(8), token0: { id: a(2) }, token1: { id: a(3) } };
    const v2p = parseSubgraphPools(graph([{ ...base, reserveUSD: '12000.5', reserve0: '1.2', reserve1: '1000' }]), request, profile, graphs[0], 2000);
    expect(v2p[0].observations).toContainEqual({ source: 'subgraph', metric: 'usd', value: '12000.5', fetchedAt: 2000, updatedAt: 1000 });
    expect(parseSubgraphPools(graph([{ ...base, feeTier: '500', totalValueLockedUSD: '120', liquidity: '900719925474099399' }]), request, profile, graphs[1], 2000)[0].fee).toBe(500);
    const row = { ...base, id: v4.id, feeTier: '10000', tickSpacing: '60', hooks: a(7), liquidity: '1', totalValueLockedUSD: '20' };
    expect(parseSubgraphPools(graph([row]), request, profile, graphs[2], 2000)[0].key).toEqual(key);
    expect(parseSubgraphPools(graph([{ ...row, hooks: a(6) }]), request, profile, graphs[2], 2000)).toEqual([]);
    expect(() => parseSubgraphPools('{"errors":[{"message":"bad"}],"data":{}}', request, profile, graphs[0], 2000)).toThrow('SUBGRAPH_QUERY_FAILED');
  });
  it('keeps successful protocol data when another graph fails, and supports removing the module by configuration', async () => {
    const fetcher = vi.fn<typeof fetch>(async (url) => String(url).endsWith('/v4') ? new Response('', { status: 502 })
      : new Response(graph([{ id: a(8), token0: { id: a(2) }, token1: { id: a(3) }, reserveUSD: '20', feeTier: '500' }])));
    const update = vi.fn();
    await runProvider('subgraph', { request, profile, signal: new AbortController().signal, http: new SourceHttp(fetcher), goPlus: vi.fn(), honeypot: vi.fn(), update });
    expect(fetcher).toHaveBeenCalledTimes(3);
    // Use distinct pool identities per protocol in production; conflicting identities are rejected by merge.
    expect(update.mock.calls.some(([pools]) => pools.length > 0)).toBe(true);
    expect(update.mock.lastCall?.[1]).toMatchObject({ status: 'ready', coverage: 'partial', error: 'SUBGRAPH_PARTIAL_FAILURE' });
    await runProvider('subgraph', { request, profile: { ...profile, subgraphs: [] }, signal: new AbortController().signal, http: new SourceHttp(fetcher), goPlus: vi.fn(), honeypot: vi.fn(), update });
    expect(fetcher).toHaveBeenCalledTimes(3);expect(update.mock.lastCall?.[1].status).toBe('skipped');
  });
  it('a failed Transit cannot block a connected Graph light result', async () => {
    const fetcher = vi.fn<typeof fetch>(async (url) => String(url).includes('/pools/quote') ? new Response('', { status: 503 })
      : new Response(graph([{ id: a(8), token0: { id: a(2) }, token1: { id: a(3) }, reserveUSD: '20' }])));
    const engine = new PoolSourceEngine(new SourceHttp(fetcher));
    try {
      const events = await Promise.all(['light', 'full'].map((type) => new Promise<PoolSourceEvent>((resolve) =>
        engine.subscribe({ ...request, type: type as 'light' | 'full' }, { ...profile, subgraphs: [graphs[0]] }, resolve))));
      expect(events.every((e) => e.pools.length > 0)).toBe(true);
      expect(events[1].sources.find((s) => s.source === 'transit')?.status).toBe('error');
    } finally { engine.dispose(); }
  });
});
