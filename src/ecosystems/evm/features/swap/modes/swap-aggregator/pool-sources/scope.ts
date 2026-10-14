import type { Address } from 'viem';
import { ZERO_ADDRESS } from '../../../../../config/chain-addresses';
import { pair, unique, usd } from './identity';
import type { PoolSourceRequest, SourcePool, SourcePair, SourceProfile } from './types';

export function sourceScope(r: PoolSourceRequest, p: SourceProfile) {
  const common = new Set(unique([...p.common, ...(p.wrappedNative !== ZERO_ADDRESS ? [ZERO_ADDRESS, p.wrappedNative] as Address[] : [])]));
  const hot = new Set(unique(p.hot)), blocked = new Set(unique(r.marketContext?.blocked ?? []));
  const funding = new Set(unique(r.marketContext?.fundraising ?? []));
  const endpoints = unique([r.marketContext?.input ?? r.tokenIn, r.marketContext?.output ?? r.tokenOut]);
  return { common, hot, blocked, funding, endpoints,
    targets: endpoints.filter((t) => !common.has(t) && !hot.has(t) && !blocked.has(t) && !funding.has(t)) };
}
/** Currency paths only, with explicit endpoint roles; never a generic four-hop DFS. */
export function currencyPathPlan(r: PoolSourceRequest, p: SourceProfile, pools: readonly SourcePool[], pairs: readonly SourcePair[] = []) {
  const s = sourceScope(r, p), a = (r.marketContext?.input ?? r.tokenIn).toLowerCase() as Address;
  const b = (r.marketContext?.output ?? r.tokenOut).toLowerCase() as Address;
  const normal = (x: Address) => (x.toLowerCase() === ZERO_ADDRESS ? p.wrappedNative : x).toLowerCase() as Address;
  const aa = normal(a), bb = normal(b), commons = unique([...s.common].map(normal));
  const evidence = new Set([...pools, ...pairs].filter((x) => x.token0 && x.token1).map((x) => pair(normal(x.token0!), normal(x.token1!))));
  let pruned = false;
  const neighbours = (x: Address) => {
    if (s.funding.has(x) || s.hot.has(x) || s.common.has(x)) return [];
    const connected = pools.filter((pool) => pool.token0 && pool.token1 && (normal(pool.token0) === normal(x) || normal(pool.token1) === normal(x)));
    const ranked = [...connected].sort((a, b) => (usd(b) ?? -1) - (usd(a) ?? -1) || a.id.localeCompare(b.id));
    const cheap = [...connected].filter((p) => p.fee !== undefined && p.fee < 1_000_000).sort((a, b) => a.fee! - b.fee!)[0];
    const priority = [...(cheap ? [cheap] : []), ...ranked.filter((pool) => usd(pool) === undefined).slice(0, 2), ...ranked];
    const list = [...new Set([...priority, ...pairs].flatMap((pool) => !pool.token0 || !pool.token1 ? []
      : normal(pool.token0) === normal(x) ? [normal(pool.token1)] : normal(pool.token1) === normal(x) ? [normal(pool.token0)] : [])),
      ].filter((y) => !s.blocked.has(y));
    if (list.length > 8) pruned = true;
    return list.slice(0, 8);
  };
  const left = unique([aa, ...neighbours(a)]), right = unique([bb, ...neighbours(b)]);
  const result = new Map<string, Address[]>();
  const add = (values: Address[]) => {
    const path = values.filter((x, i) => i === 0 || x !== values[i - 1]);
    if (new Set(path).size !== path.length || path.length - 1 + (r.marketContext?.fixedHops ?? 0) > 4) return;
    result.set(path.join(':'), path);
  };
  add([aa, bb]);
  for (const x of left) for (const y of right) {
    if (x === y || evidence.has(pair(x, y))) add([aa, x, y, bb]);
    for (const c of commons) add([aa, x, c, y, bb]);
  }
  return { paths: [...result.values()].sort((x, y) => x.length - y.length || x.join(':').localeCompare(y.join(':'))), pruned };
}
export const currencyPaths = (r: PoolSourceRequest, p: SourceProfile, pools: readonly SourcePool[], pairs: readonly SourcePair[] = []) => currencyPathPlan(r, p, pools, pairs).paths;
