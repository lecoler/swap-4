import { describe, expect, it } from 'vitest';
import { decodeAbiParameters, encodeAbiParameters, parseAbiParameters } from 'viem';
import { BSC_AGGREGATOR_PROFILE as profile } from '../../src/ecosystems/evm/domains/swap-aggregator/config/bsc';
import { bindCandidatePools } from '../../src/ecosystems/evm/domains/swap-aggregator/client';
import { getAggregatorCoreDeployment } from '../../src/ecosystems/evm/domains/swap-aggregator/deployments';
import { computeInfinityPoolId, computeV3PoolAddress, INFINITY_HOP, poolIdentity, managerPoolId } from '../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import { createRouteEdges } from '../../src/ecosystems/evm/domains/swap-aggregator/route-enumeration';
import { EMPTY_BOUNDARY } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import { aggregatorRoutePresentation } from '../../src/ecosystems/evm/domains/swap-aggregator/route-details';
import { toPricePool } from '../../src/ecosystems/evm/domains/swap-aggregator/price-pools';
import { parseSourcePools } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/providers';
import { bscSourceProfile } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/config/bsc';
import { infinityCandidate } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/infinity-pool-identity';
import type { AggregatorDeployment, InfinityKey, RouteGraph, RouteQuote } from '../../src/ecosystems/evm/domains/swap-aggregator/types';
import { ZERO_ADDRESS as Z } from '../../src/ecosystems/evm/config/chain-addresses';
import { createDiscoveryRequest } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import { configuredInfinityPools, discoverCandidatePools } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-discovery';
import { BSC_INFINITY_DYNAMIC_HOOKS } from '../../src/ecosystems/evm/domains/swap-aggregator/config/bsc-infinity';
import { subgraphRequest, parseSubgraphPools } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/subgraph/provider';
import { subgraphSources } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/subgraph/config';

describe('BSC subgraph sources', () => {
  const p = bscSourceProfile(), request = { chainId: 56, tokenIn: Z, tokenOut: '0x0e09fabb73bd3ade0a17ecc321fd13a19e81ce82' } as const;
  const v3 = p.subgraphs!.find((s) => s.protocol === 1)!, binGraph = p.subgraphs!.find((s) => s.protocol === 5)!;
  const clGraph = { ...binGraph, protocol: 4 as const, manager: profile.sources.infinitySources![0].manager };
  it('uses Pancake factories and deployer for subgraph lookups, preserving other chains', () => {
    expect(p.subgraphs?.map((s) => s.protocol)).toEqual([1, 2, 5]);
    expect(v3.v3PoolLookup).toMatchObject(profile.sources.v3Sources[1]);
    const query = subgraphRequest(request, p, v3).query;
    expect(query).toContain('known:liquidityPools(');expect(query).toContain('inputTokens_contains:');
    expect(query).not.toContain('token0:');expect(query).not.toContain('feeTier');
    for (const chain of [1, 8453, 42161]) expect(subgraphSources(chain).map((s) => s.protocol)).toEqual([0, 1, 2]);
  });
  it('maps the trading fee percentage and verifies the Pancake CREATE2 identity', () => {
    const token0 = request.tokenOut, token1 = profile.wrappedNative;
    const lookup = v3.v3PoolLookup!;
    const id = computeV3PoolAddress(lookup.factory, token0, token1, 2500, lookup.initCodeHash, lookup.poolDeployer).toLowerCase();
    const row = { id, inputTokens: [{ id: token0 }, { id: token1 }], totalValueLockedUSD: '12345',
      fees: [{ feeType: 'FIXED_PROTOCOL_FEE', feePercentage: '0.0575' }, { feeType: 'FIXED_LP_FEE', feePercentage: '0.1925' }, { feeType: 'FIXED_TRADING_FEE', feePercentage: '0.25' }] };
    const read = (rows: unknown[]) => parseSubgraphPools(JSON.stringify({ data: { known: rows } }), request, p, v3, 1000);
    expect(read([row])[0]).toMatchObject({ id, protocol: 1, fee: 2500, token0, token1: token1.toLowerCase() });
    expect(read([{ ...row, fees: row.fees.slice(0, 2) }])).toEqual([]);
    for (const percent of ['0.05', '0.25001', 'NaN', '-1']) expect(read([{ ...row, fees: [{ feeType: 'FIXED_TRADING_FEE', feePercentage: percent }] }])).toEqual([]);
    expect(read([{ ...row, inputTokens: [...row.inputTokens, { id: Z }] }])).toEqual([]);
  });
  it('queries native Infinity CL and Bin separately with their actual schema', () => {
    const cl = subgraphRequest(request, p, clGraph).query;
    const bin = subgraphRequest(request, p, binGraph).query;
    expect(cl).toContain(`token0:"${Z}"`);expect(cl).toContain('totalValueLockedUSD');expect(cl).not.toMatch(/\bliquidity\b/);
    expect(bin).toContain('lbpairs(');expect(bin).toContain(`tokenX:"${Z}"`);
    expect(bin).toContain('token0:tokenX');expect(bin).toContain('token1:tokenY');
    expect(bin).toContain('orderBy:reserveX');expect(bin).toContain('orderBy:reserveY');
    expect(bin).not.toMatch(/liquidity|totalValueLockedUSD|feeTier|reserve0|reserve1/);
  });
  it('keeps Infinity as manager-bound hints, without inventing keys or USD depth', () => {
    const id = `0x${'1'.repeat(64)}`, now = Date.now();
    const raw = JSON.stringify({ data: { _meta: { hasIndexingErrors: false, block: { timestamp: Math.floor(now / 1000) } },
      pair0: [{ id, token0: { id: Z }, token1: { id: request.tokenOut }, reserve0: '1', reserve1: '2', totalValueLockedUSD: '3', liquidity: '4' }] } });
    const bin = parseSubgraphPools(raw, request, p, binGraph, now);
    expect(bin).toHaveLength(1);expect(bin[0]).toMatchObject({ protocol: 5, manager: profile.sources.infinitySources![1].manager });
    expect(bin[0].infinityKey).toBeUndefined();expect(bin[0].observations).toEqual([]);
    expect(parseSubgraphPools(raw, request, p, clGraph, now)[0].observations.map((o) => o.metric)).toEqual(['usd']);
    expect(parseSubgraphPools(raw, request, { ...p, infinitySources: [] }, binGraph, now)).toEqual([]);
  });
});

const cl = profile.sources.infinitySources![0], bin = profile.sources.infinitySources![1];
const key:InfinityKey = { currency0: Z, currency1: '0x0e09fabb73bd3ade0a17ecc321fd13a19e81ce82', hooks: '0x32c59d556b16db81dfc32525efb3cb257f7e493d',
  poolManager: cl.manager, fee: 0x800000, parameters: `0x${'a00c2'.padStart(64, '0')}` };
const req = createDiscoveryRequest(56, Z, key.currency1);
const source = { id: computeInfinityPoolId(key), protocol: 4 as const, manager: cl.manager, token0: key.currency0, token1: key.currency1, infinityKey: key,
  sources: [], observations: [], queriedTokens: [key.currency1] };
const pool = infinityCandidate(source, req)!;
const base = getAggregatorCoreDeployment(4663)!;
const adapter = '0x1111111111111111111111111111111111111111' as const;
const deployment:AggregatorDeployment = { ...base, chainId: 56, contracts: { ...base.contracts, InfinityCLAdapter: adapter }, sourceAdapters: { [cl.manager]: adapter } };
const prepare = { context: { recipient: base.contracts.PathQuoter, finalTransferBps: 0, feeCollectionBps: 0, feePayoutBps: 0 } };

describe('BSC protocol adapters preserve the common presentation contract', () => {
  it('discovers the official dynamic-hook pool without HTTP metadata and deduplicates an existing hint', async () => {
    const configured = configuredInfinityPools(req, key.currency1, Z, profile.infinityTemplatesForPair);
    expect(configured).toHaveLength(15);
    expect(configured.find((p) => managerPoolId(p) === source.id)?.infinityKey).toEqual(key);
    expect(new Set(configured.map((p) => p.key.hooks))).toEqual(new Set(BSC_INFINITY_DYNAMIC_HOOKS));
    const jobs: string[] = [];
    const candidates = await discoverCandidatePools({ ...req, maxHops: 1n, intermediates: [], v2Sources: [], v3Sources: [], v4Sources: [] }, async (protocol, manager, ids) => {
      expect(protocol).toBe(4);expect(manager).toBe(cl.manager);jobs.push(...ids);
      return [ids.map((id) => id === source.id ? 100n : 0n), ids.map((id) => id === source.id ? 1 : 0)];
    }, { knownV4Pools: [pool], infinityTemplatesForPair: profile.infinityTemplatesForPair });
    expect(jobs.filter((id) => id === source.id)).toHaveLength(1);
    expect(candidates.pools).toEqual([pool]);
  });
  it('scopes Infinity templates to common-currency pairs and leaves other chains unchanged', () => {
    const a = '0x1111111111111111111111111111111111111111', b = '0x2222222222222222222222222222222222222222';
    expect(configuredInfinityPools(req, a, b, profile.infinityTemplatesForPair)).toEqual([]);
    expect(configuredInfinityPools(req, Z, Z, profile.infinityTemplatesForPair)).toEqual([]);
    for (const chain of [1, 8453, 42161, 4663]) expect(configuredInfinityPools(createDiscoveryRequest(chain, Z, a), Z, a)).toEqual([]);
  });
  it('keeps the complete Infinity identity, distinct from Uniswap V4 and Bin managers', () => {
    expect(source.id).toBe('0x737a7d974a19bafb34c8d74d898188c9b59689b91f291fa6ade69f71fa0f5afa');
    expect(poolIdentity({ ...pool, infinityKey: { ...key, parameters: `0x${'a00c3'.padStart(64, '0')}` } })).not.toBe(poolIdentity(pool));
    expect(infinityCandidate({ ...source, manager: bin.manager }, req)).toBeUndefined();
    expect(bindCandidatePools([pool], deployment, prepare)[0].adapter).toBe(adapter);
    expect(() => bindCandidatePools([{ ...pool, source: bin.manager }], deployment, prepare)).toThrow('SOURCE_UNSUPPORTED');
  });
  it('encodes Infinity legs without rewriting the public UI or treating them as Uni V4 keys', () => {
    const candidates:RouteGraph = { tokenIn: Z, tokenOut: key.currency1, wrappedNative: profile.wrappedNative, maxHops: 4n, pools: [pool], first: EMPTY_BOUNDARY, last: EMPTY_BOUNDARY };
    const bindings = bindCandidatePools([pool], deployment, prepare);
    const edges = createRouteEdges({ candidates, bindings, context: prepare.context, amount: 1n, largestPoolIds: [poolIdentity(pool)], depthFiltered: true });
    const leg = edges.find((e) => e.leg.protocol === 4)!.leg;
    expect(decodeAbiParameters(INFINITY_HOP, leg.data)[0].key.parameters).toBe(key.parameters);
    const quote:RouteQuote = { amountIn: 1n, amountOut: 2n, feeToken: Z, feeAmount: 0n, plan: { feeNode: (1n << 256n) - 1n, segments: [{ fundingAmount: 1n, amountInMax: 1n, amountOut: 2n,
      segment: { adapter, params: { tokens: [Z, key.currency1], hopData: [leg.data], recipient: adapter, context: '0x' as const } } }] } };
    const view = aggregatorRoutePresentation(quote, deployment, source.id, profile.wrappedNative);
    expect(view.legs[0]).toMatchObject({ protocolLabel: 'PancakeSwap Infinity CL', poolId: source.id, decodeStatus: 'ok' });
    expect(toPricePool(pool)).toMatchObject({ protocol: 5, manager: cl.manager, parameters: key.parameters });
  });
  it('uses third-party Infinity IDs only as hints and requires an on-chain identity', () => {
    const values = parseSourcePools('dexscreener', [{ chainId: 'bsc', dexId: 'pancakeswap', pairAddress: source.id,
      baseToken: { address: key.currency1 }, quoteToken: { address: Z }, labels: ['infinity'], liquidity: { usd: 1200 } }], key.currency1, bscSourceProfile());
    expect(values.map((v) => v.protocol).sort()).toEqual([4, 5]);
    expect(values.every((v) => v.infinityKey === undefined)).toBe(true);
    expect(infinityCandidate(values[0], req)).toBeUndefined();
  });
  it('keeps Pancake V3 pool deployer separate from its factory', () => {
    const s = profile.sources.v3Sources[1];expect(s.poolDeployer).not.toBe(s.factory);
    expect(s.feeTiers).toEqual([100, 500, 2500, 10000]);
    expect(profile.v2FeePips[profile.sources.v2Sources[1].factory]).toBe(2500);
  });
  it('binds FstSwap by its factory and projects V2 fees through the existing route details contract', () => {
    const factory = profile.sources.v2Sources[2].factory;
    expect(factory).toBe('0x9a272d734c5a0d7d84e0a892e891a553e8066dce');
    expect(profile.v2FeePips[factory]).toBe(3000);
    const fst = { ...deployment, contracts: { ...deployment.contracts, FstSwapV2Adapter: adapter }, sourceAdapters: { [factory]: adapter } };
    const candidate = { ...pool, protocol: 0, pool: adapter, source: factory, infinityKey: undefined };
    expect(bindCandidatePools([candidate], fst, prepare)[0].adapter).toBe(adapter);
    const quote:RouteQuote = { amountIn: 1n, amountOut: 2n, feeToken: Z, feeAmount: 0n, plan: { feeNode: (1n << 256n) - 1n, segments: [{ fundingAmount: 1n, amountInMax: 1n, amountOut: 2n,
      segment: { adapter, params: { tokens: [profile.wrappedNative, key.currency1], hopData: [encodeAbiParameters(parseAbiParameters('address'), [adapter])], recipient: adapter, context: '0x' } } }] } };
    // The same fixture address must have one role, like a real deployment.
    delete fst.contracts.InfinityCLAdapter;
    expect(aggregatorRoutePresentation(quote, fst, source.id, profile.wrappedNative).legs[0]).toMatchObject({ protocolLabel: 'FstSwap V2', fee: 3000, poolAddress: adapter, decodeStatus: 'ok' });
  });
});
