import { describe, expect, it, vi } from 'vitest';
import { ethereumSourceProfile } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/config/ethereum';
import { baseSourceProfile } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/config/base';
import { arbitrumSourceProfile } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/config/arbitrum';
import { bscSourceProfile } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/config/bsc';
import { getPoolSourceProfile } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/profiles';
import { createPoolSourceService } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/service';
import { PoolSourceEngine } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/engine';
import { SourceHttp } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/providers';
import { subgraphQuery, subgraphRequest, parseSubgraphPools } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/subgraph/provider';
import { computeV3PoolAddress, computeV4PoolId } from '../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import { isAggregatorChain } from '../../src/ecosystems/evm/domains/swap-aggregator/chain-support';
import type { PoolSourceEvent, PoolSourceRequest, SourceProfile } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/types';

const profile = ethereumSourceProfile(), zero = '0x0000000000000000000000000000000000000000';
const usdc = '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48', weth = profile.wrappedNative.toLowerCase();
const request = { chainId: 1, tokenIn: zero, tokenOut: usdc } as const;
const graph = (rows: unknown[]) => JSON.stringify({ data: { _meta: { hasIndexingErrors: false, block: { timestamp: 100 } }, known: rows } });

describe('Ethereum subgraph source integration', () => {
  it('shares stable V4 common roots across endpoint changes without changing the complete query', () => {
    const source = profile.subgraphs![2];
    const a = subgraphRequest(request, profile, source);
    const b = subgraphRequest({ ...request, tokenOut: '0x2260fac5e5542a773aa44fbcfedf7c193bc2c599' }, profile, source);
    expect(a.extensions?.commonPools).toEqual(b.extensions?.commonPools);
    expect(b.query.startsWith(a.query.slice(0, -1))).toBe(true);
    expect(b.query.length).toBeGreaterThan(a.query.length);
    expect(b.query).toEqual(subgraphQuery({ ...request, tokenOut: '0x2260fac5e5542a773aa44fbcfedf7c193bc2c599' }, profile, source));
    expect(subgraphRequest(request, profile, profile.subgraphs![1]).extensions?.commonPools).toBeGreaterThan(0);
  });
  it.each([ethereumSourceProfile(), baseSourceProfile(), arbitrumSourceProfile(), bscSourceProfile()])('keeps every protocol complete while exposing stable common roots on chain $chainId', (p) => {
    const a = '0x0000000000000000000000000000000000000002', b = '0x0000000000000000000000000000000000000003';
    const prefix = '{_meta { hasIndexingErrors block { timestamp } } ';
    for (const source of p.subgraphs!) {
      const first = subgraphRequest({ chainId: p.chainId, tokenIn: p.wrappedNative, tokenOut: a }, p, source);
      const other = subgraphRequest({ chainId: p.chainId, tokenIn: b, tokenOut: p.wrappedNative }, p, source);
      const length = first.extensions!.commonPools;
      expect(first.query).not.toMatch(/\b(?:reserve0|reserve1|liquidity)\b/);
      if (source.protocol !== 5) expect(first.query).toContain(source.protocol === 0 ? 'reserveUSD' : 'totalValueLockedUSD');
      const common = first.query.slice(prefix.length, prefix.length + length);
      expect(other.query.slice(prefix.length, prefix.length + other.extensions!.commonPools)).toBe(common);
      expect(common).not.toContain(a);expect(common).not.toContain(b);
      expect(first.query.slice(prefix.length + length)).toContain('endpoint');
      expect(subgraphRequest({ chainId: p.chainId, tokenIn: a, tokenOut: p.wrappedNative }, p, source)).toEqual(first);
      if (source.v2PoolLookup || source.v3PoolLookup) {
        const commonIds = JSON.parse(common.match(/id_in:(\[[^\]]*\])/)![1]);
        const scopedIds = JSON.parse(first.query.slice(prefix.length + length).match(/id_in:(\[[^\]]*\])/)![1]);
        expect(commonIds.length).toBeGreaterThan(0);expect(scopedIds.length).toBeGreaterThan(0);
        expect(new Set([...commonIds, ...scopedIds]).size).toBe(commonIds.length + scopedIds.length);
      } else {
        expect(first.query).toContain('first:8');expect(first.query).toContain('orderDirection:desc');
      }
    }
  });
  it('registers discovery independently of trading deployments and leaves other engines unchanged', () => {
    expect(getPoolSourceProfile(1)).toEqual(profile);
    expect(getPoolSourceProfile(4663)?.subgraphs).toEqual([]);
    expect(getPoolSourceProfile(56)?.chainId).toBe(56);
    expect(profile.subgraphs?.map((source) => source.endpoint)).toEqual([2, 3, 4].map((v) => `https://api.muskswap.club/graph/ethereum/v${v}`));
    expect(isAggregatorChain(1)).toBe(true);
    expect(isAggregatorChain(4663)).toBe(true);
  });
  it('looks up V3 pool IDs for every configured fee with deduplicated ETH/WETH; V4 keeps its query', () => {
    const query = subgraphQuery(request, profile, profile.subgraphs![1]);
    expect(query).toContain('common0:pools(first:1000');
    const ids = JSON.parse(query.match(/id_in:(\[[^\]]*\])/)![1]);
    expect(ids).toHaveLength(24);expect(new Set(ids).size).toBe(24);
    expect(ids).toContain('0x88e6a0c2ddd26feeb64f039a2c41296fcb3f5640'); // USDC/WETH 0.05%.
    expect(ids).toContain('0x8ad599c3a0ff1de082011efddc58f1908eb6e6d8'); // USDC/WETH 0.3%.
    expect(query).not.toContain('token0_in');expect(query).not.toContain('token1_in');
    expect(query).not.toContain(zero);
    expect(query).not.toContain('pair0:');
    const v2 = subgraphQuery(request, profile, profile.subgraphs![0]);
    const v2Ids = JSON.parse(v2.match(/id_in:(\[[^\]]*\])/)![1]);
    expect(v2Ids).toHaveLength(6);expect(v2Ids).toContain('0xb4e16d0168e52d35cacd2c6185b44281ec28c9dc');
    const v4 = subgraphQuery(request, profile, profile.subgraphs![2]);
    expect(v4).toContain(`token0:"${zero}"`);
    expect(v4).toContain('fee tickSpacing hooks');
    expect(v4).not.toContain('feeTier');
  });
  it('keeps both ordinary endpoint discovery queries and accepts their unconfigured fees', () => {
    const token = '0x2260fac5e5542a773aa44fbcfedf7c193bc2c599';
    const r = { ...request, tokenIn: usdc, tokenOut: token } as const;
    const source = profile.subgraphs![1], query = subgraphQuery(r, profile, source);
    expect(query).toContain(`endpoint0a:pools(first:16,where:{token0:"${token}"},orderBy:totalValueLockedUSD,orderDirection:desc)`);
    expect(query).toContain(`endpoint0b:pools(first:16,where:{token1:"${token}"},orderBy:totalValueLockedUSD,orderDirection:desc)`);
    expect(query).not.toContain('feeTier_in');
    const lookup = source.v3PoolLookup!;
    const pool = computeV3PoolAddress(lookup.factory, token, usdc, 200, lookup.initCodeHash).toLowerCase();
    expect(parseSubgraphPools(graph([{ id: pool, token0: { id: token }, token1: { id: usdc }, feeTier: '200' }]), r, profile, source, 1)[0])
      .toMatchObject({ id: pool, fee: 200, token0: token, token1: usdc });
  });
  it('uses the supplied chain factory/hash/fees and excludes blocked tokens from address lookup', () => {
    const token = '0x0000000000000000000000000000000000000002', blocked = '0x0000000000000000000000000000000000000003';
    const lookup = { ...profile.subgraphs![1].v3PoolLookup!, factory: '0x0000000000000000000000000000000000000004' as const, feeTiers: [250, 250, 3000] };
    const p: SourceProfile = { ...profile, chainId: 999, common: [zero, token, blocked] };
    const r: PoolSourceRequest = { chainId: 999, tokenIn: zero, tokenOut: token,
      marketContext: { input: zero, output: token, fixedHops: 1, blocked: [blocked], fundraising: [] } };
    const query = subgraphQuery(r, p, { ...profile.subgraphs![1], chainId: 999, v3PoolLookup: lookup });
    const ids = JSON.parse(query.match(/id_in:(\[[^\]]*\])/)![1]);
    expect(ids).toEqual([250, 3000].map((fee) => computeV3PoolAddress(lookup.factory, token, profile.wrappedNative, fee, lookup.initCodeHash).toLowerCase()).sort());
    expect(query).not.toContain(blocked);expect(query).not.toContain('endpoint');
  });
  it('validates Ethereum V4 PoolKey hashes and keeps only TVL from cached depth metadata', () => {
    const key = { currency0: zero, currency1: usdc, fee: 500, tickSpacing: 10, hooks: zero } as const;
    const row = { id: computeV4PoolId(key), token0: { id: zero }, token1: { id: usdc }, fee: '500',
      tickSpacing: '10', hooks: zero, liquidity: '123456789123456789', totalValueLockedUSD: '900' };
    expect(parseSubgraphPools(graph([row]), request, profile, profile.subgraphs![2], 200000)[0]).toMatchObject({ key,
      manager: '0x000000000004444c5dc75cb358380d2e3de08a90', observations: [
        { source: 'subgraph', metric: 'usd', value: row.totalValueLockedUSD, fetchedAt: 200000, updatedAt: 100000 },
      ] });
    expect(parseSubgraphPools(graph([{ ...row, fee: '3000' }]), request, profile, profile.subgraphs![2], 200000)).toEqual([]);
  });
  it.each([false, true])('default service fallback shares Transit and Graph requests, isolating V4 and Transit failure (%s)', async (transitFails) => {
    const fetcher = vi.fn<typeof fetch>(async (url) => {
      if (new URL(String(url)).pathname === '/pools/quote') return transitFails ? new Response('', { status: 503 }) : new Response(JSON.stringify({ schemaVersion: 1, chainId: 1,
        tokenIn: zero, tokenOut: usdc, status: 'ready', coverage: 'partial', pools: [{ id: '0x88e6a0c2ddd26feeb64f039a2c41296fcb3f5640',
          protocol: 1, factory: '0x1f98431c8ad98523631ae4a59f267346ea31f984', token0: usdc, token1: weth, fee: 500 }] }));
      if (String(url).endsWith('/v4')) return new Response('', { status: 503 });
      const v2 = String(url).endsWith('/v2');
      return new Response(graph([{ id: v2 ? '0xb4e16d0168e52d35cacd2c6185b44281ec28c9dc' : '0x88e6a0c2ddd26feeb64f039a2c41296fcb3f5640',
        token0: { id: usdc }, token1: { id: weth }, feeTier: '500', liquidity: '100', reserveUSD: '10', totalValueLockedUSD: '10' }]));
    });
    const engine = new PoolSourceEngine(new SourceHttp(fetcher));
    const service = createPoolSourceService(undefined, () => { throw new Error('Worker unavailable'); }, async () => engine);
    const subscribe = (type: 'light' | 'full') => new Promise<PoolSourceEvent>((resolve) => service.subscribe({ ...request, type }, resolve));
    try {
      const [light, full] = await Promise.all([subscribe('light'), subscribe('full')]);
      expect(fetcher).toHaveBeenCalledTimes(4);
      const paths = fetcher.mock.calls.map(([url]) => new URL(String(url)).pathname);
      expect(paths.sort()).toEqual(['/graph/ethereum/v2', '/graph/ethereum/v3', '/graph/ethereum/v4', '/pools/quote']);
      const v3Call = fetcher.mock.calls.find(([url]) => String(url).endsWith('/v3'))!;
      expect(JSON.parse(String(v3Call[1]?.body)).query).toContain('id_in:');
      expect(light.pools.length).toBeGreaterThan(0);
      expect(full.pools.map((pool) => pool.protocol).sort()).toEqual([0, 1]);
      expect(full.sources.find((source) => source.source === 'subgraph')).toMatchObject({ status: 'ready', error: 'SUBGRAPH_PARTIAL_FAILURE' });
      expect(full.sources.find((source) => source.source === 'transit')?.status).toBe(transitFails ? 'error' : 'ready');
      expect(full.pools.find((pool) => pool.protocol === 1)?.sources.sort()).toEqual(transitFails ? ['subgraph'] : ['subgraph', 'transit']);
      expect((await subscribe('full')).candidateVersion).toEqual(full.candidateVersion);
      expect(fetcher).toHaveBeenCalledTimes(4);
    } finally { engine.dispose(); }
  });
});
