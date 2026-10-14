import type { Address } from 'viem';
import { poolId, usd, pair } from './identity';
import { currencyPathPlan, sourceScope } from './scope';
import type { PoolSourceRequest, SourcePool, SourcePair, SourceProfile } from './types';

export const SOURCE_SELECTION = { poolsPerPair: 8, identitiesPerEndpoint: 8, currencyPaths: 8, unknown: 2 } as const;
export function selectSourcePools(pools: readonly SourcePool[], maximum = SOURCE_SELECTION.poolsPerPair, protectedIds = new Set<string>(), verifiedIds = new Set<string>()) {
  const sorted = [...pools].sort((a, b) => (usd(b) ?? -1) - (usd(a) ?? -1) || poolId(a).localeCompare(poolId(b)));
  const result: SourcePool[] = [], seen = new Set<string>();
  const add = (p?: SourcePool) => { if (p && result.length < maximum && !seen.has(poolId(p))) { result.push(p);seen.add(poolId(p)); } };
  sorted.filter((p) => protectedIds.has(poolId(p))).forEach(add);
  const verified = sorted.filter((p) => verifiedIds.has(poolId(p)));
  // Keep one proven identity before optional metadata can consume every slot.
  // Low-fee and unknown-depth alternatives retain their existing reservations.
  add(verified[0]);
  add([...sorted].filter((p) => p.fee !== undefined && p.fee < 1_000_000).sort((a, b) => a.fee! - b.fee!)[0]);
  sorted.filter((p) => usd(p) === undefined || p.key && (p.key.hooks !== '0x0000000000000000000000000000000000000000' || p.key.fee === 0x800000))
    .slice(0, SOURCE_SELECTION.unknown).forEach(add);
  verified.forEach(add);
  sorted.forEach(add);return result;
}
export function selectSourceGraph(request: PoolSourceRequest, profile: SourceProfile, pools: readonly SourcePool[], protectedIds = new Set<string>(), pairs: readonly SourcePair[] = [], verifiedIds = new Set<string>()) {
  const normal = (a: Address) => (a.toLowerCase() === '0x0000000000000000000000000000000000000000' ? profile.wrappedNative : a).toLowerCase() as Address;
  const grouped = new Map<string, SourcePool[]>();
  for (const p of pools) if (p.token0 && p.token1) { const k = pair(p.token0, p.token1), list = grouped.get(k) ?? [];list.push(p);grouped.set(k, list); }
  const selected = [...grouped.values()].flatMap((values) => selectSourcePools(values, SOURCE_SELECTION.poolsPerPair, protectedIds, verifiedIds));
  const values = new Map<string, number>();
  for (const p of selected) {
    const value = usd(p);if (value === undefined) continue;
    const k = pair(normal(p.token0!), normal(p.token1!));values.set(k, Math.max(values.get(k) ?? 0, value));
  }
  const plan = currencyPathPlan(request, profile, selected, pairs), paths = plan.paths;
  const score = (path: Address[]) => {
    const v = path.slice(1).map((b, i) => values.get(pair(path[i], b)));
    return v.length && v.every((x) => x !== undefined) ? Math.min(...v as number[]) : undefined;
  };
  const endpoints = new Set(sourceScope(request, profile).targets.map(normal));
  const evidence = new Set([...selected, ...pairs].filter((p) => p.token0 && p.token1)
    .map((p) => pair(normal(p.token0!), normal(p.token1!))));
  const endpointSupport = (path: Address[]) => path.length < 2 ? 0
    : Number(endpoints.has(path[0]) && evidence.has(pair(path[0], path[1])))
      + Number(endpoints.has(path[path.length - 1]) && evidence.has(pair(path[path.length - 2], path[path.length - 1])));
  // Prefer a discovered endpoint connection over a shorter, purely speculative
  // endpoint/base edge. Otherwise those short paths consume all eight slots
  // before the parent/common probes needed to connect a real endpoint pool.
  paths.sort((a, b) => (score(b) ?? -1) - (score(a) ?? -1) || endpointSupport(b) - endpointSupport(a)
    || a.length - b.length || a.join(':').localeCompare(b.join(':')));
  const keep: Address[][] = [];
  const add = (path?: Address[]) => { if (path && keep.length < SOURCE_SELECTION.currencyPaths && !keep.includes(path)) keep.push(path); };
  add(paths.find((p) => p.length <= 2));
  const protectedPairs = new Set(selected.filter((p) => protectedIds.has(poolId(p))).map((p) => pair(normal(p.token0!), normal(p.token1!))));
  paths.filter((p) => p.slice(1).some((b, i) => protectedPairs.has(pair(p[i], b)))).forEach(add);
  const hinted = new Set(pairs.map((p) => pair(normal(p.token0), normal(p.token1))));
  paths.filter((p) => p.slice(1).every((b, i) => hinted.has(pair(p[i], b)))).forEach(add);
  paths.filter((p) => score(p) === undefined).slice(0, SOURCE_SELECTION.unknown).forEach(add);
  paths.forEach(add);
  const allowed = new Set(keep.flatMap((path) => path.slice(1).map((b, i) => pair(path[i], b))));
  const result = selected.filter((p) => allowed.has(pair(normal(p.token0!), normal(p.token1!))));
  return { pools: result, paths: keep, allowed, pruned: plan.pruned || selected.length !== pools.length || keep.length !== paths.length };
}
