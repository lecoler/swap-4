import type { Hex } from 'viem';
import type { AggregatorClient } from '../../../../domains/swap-aggregator/client';
import { validDepthBatch, type PoolRead } from '../../../../domains/swap-aggregator/candidate-discovery';
import { candidatePoolKey, computeV4PoolId } from '../../../../domains/swap-aggregator/pool-address';
import type { Pool } from '../../../../domains/swap-aggregator/types';

export const DIRECTORY_DEPTH_POLICY = { batchSize: 1000, concurrency: 2 } as const;

/** Validate real pool states before their currencies enter cross-protocol probing. */
export async function readDirectoryDepths(pools: readonly Pool[], client: AggregatorClient,
  reads: Map<string, PoolRead>, active: () => void): Promise<void> {
  active();
  const unique = new Map(pools.map((pool) => [candidatePoolKey(pool), pool]));
  const groups = new Map<string, Pool[]>();
  for (const [id, pool] of unique) if (!reads.has(id)) {
    const source = pool.source.toLowerCase(), group = groups.get(source) ?? [];
    group.push(pool); groups.set(source, group);
  }
  const jobs = [...groups.values()].flatMap((group) => {
    const batches: Pool[][] = [];
    for (let i = 0; i < group.length; i += DIRECTORY_DEPTH_POLICY.batchSize) batches.push(group.slice(i, i + DIRECTORY_DEPTH_POLICY.batchSize));
    return batches;
  });
  let next = 0, failed = false;
  const worker = async () => {
    while (!failed && next < jobs.length) {
      active(); const batch = jobs[next++];
      try {
        const values = await client.readDepthBatch(2, batch[0].source, batch.map((p) => computeV4PoolId(p.key) as Hex));
        active();
        if (!validDepthBatch(values, batch.length)) throw new Error('AGGREGATOR_INVALID_DEPTH_RESULT');
        batch.forEach((pool, i) => reads.set(candidatePoolKey(pool), { pool, depth: values[0][i], state: values[1][i], snapshot: values[2]?.[i] }));
      } catch (error) { failed = true; throw error; }
    }
  };
  await Promise.all(Array.from({ length: Math.min(jobs.length, DIRECTORY_DEPTH_POLICY.concurrency) }, worker));
}
