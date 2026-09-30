import { poolIdentity } from '../../../../domains/swap-aggregator/client';
import type { CandidateSelection, Candidates } from '../../../../domains/swap-aggregator/types';

/** Request-local policy: endpoint top three, interior largest; never re-fetch pools. */
export function selectAggregatorCandidates(candidates: Candidates, perPair: 1 | 3 = 3): CandidateSelection {
  if (candidates.pools.length !== candidates.depths.length || candidates.pools.length !== candidates.depthStates.length) {
    throw new Error('AGGREGATOR_CANDIDATE_DEPTH_MISMATCH');
  }
  const groups = new Map<string, number[]>();
  candidates.pools.forEach((pool, i) => {
    if (![1, 2, 3].includes(candidates.depthStates[i])) throw new Error('AGGREGATOR_CANDIDATE_DEPTH_STATE');
    const key = [pool.key.currency0.toLowerCase(), pool.key.currency1.toLowerCase()].sort().join(':');
    const group = groups.get(key) ?? [];
    group.push(i); groups.set(key, group);
  });
  const keep = new Set<number>();
  const largestPoolIds: CandidateSelection['largestPoolIds'][number][] = [];
  for (const group of groups.values()) {
    group.sort((a, b) => {
      const unknownA = candidates.depthStates[a] === 3, unknownB = candidates.depthStates[b] === 3;
      if (unknownA !== unknownB) return unknownA ? 1 : -1;
      return candidates.depths[a] === candidates.depths[b] ? a - b : candidates.depths[a] > candidates.depths[b] ? -1 : 1;
    });
    largestPoolIds.push(poolIdentity(candidates.pools[group[0]]));
    for (const i of group.slice(0, perPair)) keep.add(i);
  }
  for (const boundary of [candidates.first, candidates.last]) {
    if (!boundary.enabled || boundary.internalMarket) continue;
    const id = poolIdentity(boundary.pool);
    const index = candidates.pools.findIndex((pool) => poolIdentity(pool) === id);
    if (index < 0 && candidates.hasRoute) throw new Error('AGGREGATOR_FIXED_POOL_MISSING');
    if (index >= 0) keep.add(index);
  }
  const indices = candidates.pools.map((_, i) => i).filter((i) => keep.has(i));
  return { largestPoolIds, depthFiltered: indices.length !== candidates.pools.length, candidates: {
    ...candidates, pools: indices.map((i) => candidates.pools[i]), depths: indices.map((i) => candidates.depths[i]),
    depthStates: indices.map((i) => candidates.depthStates[i]),
    ...(candidates.snapshots ? { snapshots: indices.map((i) => candidates.snapshots![i]) } : {}),
  } };
}

/** Preserve the graph for amount-aware selection; route count is bounded after local ranking. */
export function selectAmountAwareCandidates(candidates: Candidates, perPair: 1 | 3 = 1): CandidateSelection {
  const baseline = selectAggregatorCandidates(candidates, perPair);
  if (!candidates.snapshots) return baseline;
  if (candidates.snapshots.length !== candidates.pools.length) throw new Error('AGGREGATOR_CANDIDATE_SNAPSHOT_MISMATCH');
  return { candidates, largestPoolIds: baseline.largestPoolIds, depthFiltered: false };
}
