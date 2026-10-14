import { parseAbi, type Address } from 'viem';
import { ZERO_ADDRESS } from '../../config/chain-addresses';
import type { AggregatorClient } from './client';
import { discoverCandidatePools, type DiscoveryOptions, type PoolRead } from './candidate-discovery';
import { localPairScope, mergedPairConnections } from './local-pair-scope';
import { candidatePoolKey, orderedTokens } from './pool-address';
import type { DiscoveryRequest, Pool, PoolSnapshot } from './types';

export const FACTORY_V2_ABI = parseAbi([
  'struct Pair { address token0; address token1; }',
  'struct Snapshot { uint256 depth; uint8 state; uint256 data; }',
  'struct PairSnapshot { address pool; Snapshot snapshot; }',
  'function readV2Pairs(address factory, Pair[] pairs, uint256 cursor) view returns (PairSnapshot[] values, uint256 nextCursor)',
]);

/** CREATE factories resolve identities and mutable reserves in the same RPC. */
export async function discoverFactoryV2(request: DiscoveryRequest, client: AggregatorClient, common: readonly Address[], options: DiscoveryOptions) {
  const active = () => { if (options.current && !options.current()) throw new DOMException('Discovery superseded', 'AbortError'); };
  active();
  const first = options.first?.enabled ? options.first : undefined, last = options.last?.enabled ? options.last : undefined;
  const scope = localPairScope(first?.tokenOut ?? request.tokenIn, last?.tokenIn ?? request.tokenOut, common,
    request.intermediates, request.wrappedNative, [...first ? [first.tokenIn] : [], ...last ? [last.tokenOut] : []]);
  const pairs = new Map(mergedPairConnections(scope.currencies, new Set(), request.wrappedNative, scope).pairs
    .map(([a, b]) => { const [token0, token1] = orderedTokens(a, b);return [`${token0}:${token1}`, { token0, token1 }] as const; }));
  for (const pool of [...options.knownAddressPools ?? [], ...[first, last].flatMap((b) => b && !b.internalMarket ? [b.pool] : [])]) {
    const [token0, token1] = orderedTokens(pool.key.currency0, pool.key.currency1);
    pairs.set(`${token0}:${token1}`, { token0, token1 });
  }
  const queries = [...pairs.values()], pools: Pool[] = [], reads = new Map<string, PoolRead>();
  const catalog = options.poolCatalog;
  const catalogPools = catalog && queries.every((p) => catalog.pair(p.token0, p.token1)?.some((pool) => pool.protocol === 0))
    ? queries.flatMap((p) => catalog.pair(p.token0, p.token1)!.filter((pool) => pool.protocol === 0)) : undefined;
  // A covered graph reads fresh reserves directly. Mixed/unknown graphs retain
  // readV2Pairs so adding this catalog never creates an extra RPC for PGP.
  if (catalogPools && request.v2Sources.length === 1) {
    const [depths, states, snapshots] = await client.readDepthBatch(0, request.v2Sources[0].factory, catalogPools.map((p) => p.pool));
    active();
    catalogPools.forEach((pool, i) => { pools.push(pool);reads.set(candidatePoolKey(pool), { pool, depth: depths[i], state: states[i], snapshot: snapshots?.[i] }); });
  }
  for (const [sourceIndex, source] of (catalogPools && request.v2Sources.length === 1 ? [] : request.v2Sources).entries()) {
    let cursor = 0;
    while (cursor < queries.length) {
      active();
      const [rows, next] = await client.call<readonly [readonly { pool: Address; snapshot: { depth: bigint; state: number; data: bigint } }[], bigint]>(
        client.deployment.contracts.CandidatePools, FACTORY_V2_ABI, 'readV2Pairs', [source.factory, queries, BigInt(cursor)], undefined, 0n, 12_000_000n);
      active();
      if (!rows.length || next !== BigInt(cursor + rows.length) || next > BigInt(queries.length)) throw new Error('AGGREGATOR_INVALID_DEPTH_CURSOR');
      rows.forEach((row, i) => {
        const { token0: currency0, token1: currency1 } = queries[cursor + i];
        if (row.snapshot.state === 3) throw new Error('AGGREGATOR_DEPTH_CALL_FAILED');
        if (row.pool.toLowerCase() === ZERO_ADDRESS) return;
        const pool: Pool = { protocol: 0, source: source.factory, reader: ZERO_ADDRESS, pool: row.pool, sourceIndex: BigInt(sourceIndex),
          key: { currency0, currency1, fee: 0, tickSpacing: 0, hooks: ZERO_ADDRESS } };
        const { depth, state, data } = row.snapshot, mask = (1n << 112n) - 1n;
        const snapshot: PoolSnapshot = { depth, state, reserve0: data & mask, reserve1: data >> 112n & mask,
          sqrtPriceX96: 0n, tick: 0, lpFee: 0, protocolFee: 0 };
        pools.push(pool);reads.set(candidatePoolKey(pool), { pool, depth, state, snapshot });
      });
      cursor = Number(next);
    }
  }
  return discoverCandidatePools({ ...request, v2Sources: [], v3Sources: [], v4Sources: [], infinitySources: [] },
    () => { throw new Error('AGGREGATOR_FACTORY_SNAPSHOT_MISSING'); },
    { ...options, knownAddressPools: pools, poolReads: reads });
}
