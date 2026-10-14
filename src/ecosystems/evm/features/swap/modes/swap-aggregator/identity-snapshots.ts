import type { AggregatorClient, IdentitySnapshot, PoolIdentityQuery, InfinityIdentityQuery, InfinityIdentity } from '../../../../domains/swap-aggregator/client';
import type { DepthReadJob, PoolRead } from '../../../../domains/swap-aggregator/candidate-discovery';
import { candidatePoolKey, managerPoolId, isManagerPool } from '../../../../domains/swap-aggregator/pool-address';
import type { Pool } from '../../../../domains/swap-aggregator/types';

export interface IdentityReadContext {
  read(queries: readonly PoolIdentityQuery[]): Promise<IdentitySnapshot[]>;
  readInfinity(queries: readonly InfinityIdentityQuery[]): Promise<InfinityIdentity[]>;
  remember(pool: Pool, value: IdentitySnapshot): void;
}

/** One preparation submits V2/V3/V4 missing identities together, without an RPC per protocol. */
export function createIdentitySnapshotReader(client: AggregatorClient, current: () => boolean, reads: Map<string, PoolRead>, known: () => readonly Pool[] = () => []): IdentityReadContext {
  let pending: { queries: readonly PoolIdentityQuery[]; resolve: (rows: IdentitySnapshot[]) => void; reject: (error: unknown) => void }[] = [];
  let pendingInfinity: { queries: readonly InfinityIdentityQuery[]; resolve: (rows: InfinityIdentity[]) => void; reject: (error: unknown) => void }[] = [];
  let queued = false;
  const schedule = () => {
    if (queued) return;queued = true;
    void Promise.resolve().then(async () => {
      const batch = pending, infinityBatch = pendingInfinity;pending = [];pendingInfinity = [];queued = false;
      try {
        const groups = new Map<string, Pool[]>();
        const queries = batch.flatMap((entry) => entry.queries), infinityQueries = infinityBatch.flatMap((entry) => entry.queries);
        const queried = new Set([...queries.map((q) => q.protocol === 2 ? `${q.source.toLowerCase()}:${q.id.toLowerCase()}` : q.id.toLowerCase()),
          ...infinityQueries.map((q) => `${q.manager.toLowerCase()}:${q.id.toLowerCase()}`)]);
        for (const pool of known()) {
          const id = candidatePoolKey(pool);if (queried.has(id)) continue;queried.add(id);
          const key = `${pool.protocol}:${pool.source.toLowerCase()}`, list = groups.get(key) ?? [];
          list.push(pool);groups.set(key, list);
        }
        const pools = [...groups.values()];
        const jobs: DepthReadJob[] = pools.map((rows) => ({ protocol: rows[0].protocol, source: rows[0].source,
          ids: rows.map((pool) => isManagerPool(pool.protocol) ? managerPoolId(pool) : pool.pool) }));
        const readAt = Date.now();
        const result = await client.readPoolsWithIdentity(queries, jobs, current, infinityQueries);
        if (current()) pools.forEach((rows, i) => rows.forEach((pool, j) => reads.set(candidatePoolKey(pool), {
          pool, depth: result.depths[i][0][j], state: result.depths[i][1][j], snapshot: result.depths[i][2]?.[j], readAt,
        })));
        let offset = 0;
        for (const entry of batch) { entry.resolve(result.identities.slice(offset, offset + entry.queries.length));offset += entry.queries.length; }
        offset = 0;
        for (const entry of infinityBatch) { entry.resolve(result.infinity.slice(offset, offset + entry.queries.length));offset += entry.queries.length; }
      } catch (error) { [...batch, ...infinityBatch].forEach((entry) => entry.reject(error)); }
    });
  };
  return {
    read(queries) {
      if (!queries.length) return Promise.resolve([]);
      return new Promise((resolve, reject) => {
        pending.push({ queries, resolve, reject });
        schedule();
      });
    },
    readInfinity(queries) {
      if (!queries.length) return Promise.resolve([]);
      return new Promise((resolve, reject) => {
        pendingInfinity.push({ queries, resolve, reject });schedule();
      });
    },
    remember(pool, value) {
      if (current()) reads.set(candidatePoolKey(pool), { pool, depth: value.snapshot.depth, state: value.snapshot.state,
        snapshot: value.snapshot, readAt: value.readAt });
    },
  };
}
