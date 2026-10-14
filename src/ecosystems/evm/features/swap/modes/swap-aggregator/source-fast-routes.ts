import type { Address, Hex } from 'viem';
import { ZERO_ADDRESS } from '../../../../config/chain-addresses';
import { EMPTY_BOUNDARY } from '../../../../domains/swap-aggregator/candidate-request';
import { candidatePoolKey, computeV4PoolId } from '../../../../domains/swap-aggregator/pool-address';
import type { Boundary, DiscoveryRequest, KnownPoolRoutes, Pool } from '../../../../domains/swap-aggregator/types';
import { resolvePoolIdentity } from './pool-identity';
import type { PoolSourceEvent } from './pool-sources/types';
import { infinityCandidate } from './infinity-pool-identity';

/** Only exact configured identities enter the fast path. Missing identity stays in full discovery. */
export function sourceFastRoutes(request: DiscoveryRequest, event: PoolSourceEvent,
  hashes: Readonly<Record<string, Hex>>, boundaries: { first?: Boundary; last?: Boundary } = {}): KnownPoolRoutes | undefined {
  const pools: Pool[] = [];
  for (const p of event.pools) {
    if (!p.token0 || !p.token1) continue;
    if (p.protocol === 4 || p.protocol === 5) {
      const pool = infinityCandidate(p, request);
      if (pool && pool.key.currency0 === p.token0 && pool.key.currency1 === p.token1) pools.push(pool);
    } else if (p.protocol === 2) {
      const i = request.v4Sources.findIndex((s) => s.manager.toLowerCase() === p.manager);
      if (i < 0 || !p.key || p.token0 !== p.key.currency0 || p.token1 !== p.key.currency1 || computeV4PoolId(p.key) !== p.id) continue;
      pools.push({ protocol: 2, source: request.v4Sources[i].manager, reader: request.v4Sources[i].stateView,
        sourceIndex: BigInt(i), pool: ZERO_ADDRESS, key: p.key });
    } else if (p.protocol === 0 || p.protocol === 1) {
      const pool = resolvePoolIdentity(request, { protocol: p.protocol, address: p.id as Address,
        token0: p.token0, token1: p.token1, fee: p.fee, tokens: new Set([p.token0, p.token1]) }, hashes);
      if (pool) pools.push(pool);
    }
  }
  if (!pools.length) return;
  const first = boundaries.first ?? EMPTY_BOUNDARY, last = boundaries.last ?? EMPTY_BOUNDARY;
  for (const boundary of [first, last]) if (boundary.enabled && !boundary.internalMarket) pools.push(boundary.pool);
  return { kind: 'known-pools', tokenIn: request.tokenIn, tokenOut: request.tokenOut,
    wrappedNative: request.wrappedNative, maxHops: request.maxHops,
    pools: [...new Map(pools.map((p) => [candidatePoolKey(p), p])).values()], first, last };
}
