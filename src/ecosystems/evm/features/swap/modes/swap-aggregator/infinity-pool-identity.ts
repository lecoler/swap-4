import type { Address } from 'viem';
import { ZERO_ADDRESS } from '../../../../config/chain-addresses';
import { SWAP_REFRESH_POLICY } from '../../../../config/quote-lifetime';
import type { AggregatorClient } from '../../../../domains/swap-aggregator/client';
import { candidatePoolKey, computeInfinityPoolId, isInfinity } from '../../../../domains/swap-aggregator/pool-address';
import type { DiscoveryRequest, Pool } from '../../../../domains/swap-aggregator/types';
import type { PoolRead } from '../../../../domains/swap-aggregator/candidate-discovery';
import type { SourcePool } from './pool-sources/types';
import type { IdentityReadContext } from './identity-snapshots';

export function infinityCandidate(p: SourcePool, request: DiscoveryRequest): Pool | undefined {
  const k = p.infinityKey;
  const index = request.infinitySources?.findIndex((s) => s.protocol === p.protocol && s.manager.toLowerCase() === p.manager) ?? -1;
  if (!k || index < 0 || computeInfinityPoolId(k) !== p.id || k.poolManager !== p.manager
    || p.token0 && p.token0 !== k.currency0 || p.token1 && p.token1 !== k.currency1) return;
  return { protocol: p.protocol!, source: k.poolManager, reader: k.poolManager, pool: ZERO_ADDRESS, sourceIndex: BigInt(index), infinityKey: k,
    key: { currency0: k.currency0, currency1: k.currency1, hooks: k.hooks, fee: k.fee, tickSpacing: Number(BigInt(k.parameters) >> 16n & 0xffffffn) } };
}
/** Immutable identities only; live snapshots are shared with the current discovery. */
export function createInfinityIdentityReader() {
  const cache = new Map<string, { pool?: SourcePool; at: number }>();
  return async (request: DiscoveryRequest, client: AggregatorClient, hints: readonly SourcePool[], current: () => boolean,
    readMissing: boolean, reads: Map<string, PoolRead>, combined?: IdentityReadContext): Promise<SourcePool[]> => {
    if (!client.deployment.infinitySnapshots || !request.infinitySources?.length) return [];
    const result: SourcePool[] = [], pending: SourcePool[] = [];
    const id = (p: SourcePool) => `${client.deployment.chainId}:${p.protocol}:${p.manager}:${p.id}`;
    for (const hint of hints) {
      if (!isInfinity(hint.protocol ?? -1) || !request.infinitySources.some((s) => s.protocol === hint.protocol && s.manager.toLowerCase() === hint.manager)) continue;
      const cached = cache.get(id(hint));
      const known = cached?.pool ?? (infinityCandidate(hint, request) ? hint : undefined);
      if (known) result.push({ ...hint, ...known, observations: hint.observations, queriedTokens: hint.queriedTokens });
      else if (readMissing && (!cached || Date.now() < cached.at || Date.now() - cached.at >= SWAP_REFRESH_POLICY.routeRediscoveryMs)) pending.push(hint);
    }
    if (pending.length) {
      const queries = pending.map((p) => ({ protocol: p.protocol as 4 | 5, manager: p.manager!, id: p.id }));
      const rows = combined ? await combined.readInfinity(queries) : await client.readInfinityIdentities(queries, current);
      for (const [i, row] of rows.entries()) {
        const hint = pending[i];cache.set(id(hint), { at: Date.now() });
        if (!row.valid || computeInfinityPoolId(row.key) !== hint.id) continue;
        const key = Object.fromEntries(Object.entries(row.key).map(([k, v]) => [k, typeof v === 'string' ? v.toLowerCase() : v])) as typeof row.key;
        if (hint.token0 && hint.token0 !== key.currency0 || hint.token1 && hint.token1 !== key.currency1) continue;
        const p: SourcePool = { ...hint, infinityKey: key, token0: key.currency0 as Address, token1: key.currency1 as Address, fee: key.fee };
        const pool = infinityCandidate(p, request);if (!pool) continue;
        cache.set(id(hint), { pool: p, at: Date.now() });result.push(p);
        reads.set(candidatePoolKey(pool), { pool, depth: row.snapshot.depth, state: row.snapshot.state, snapshot: row.snapshot, readAt: row.readAt });
      }
      while (cache.size > 512) cache.delete(cache.keys().next().value!);
    }
    return result;
  };
}
