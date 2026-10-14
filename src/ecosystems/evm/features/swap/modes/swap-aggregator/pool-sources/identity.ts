import type { Address, Hex } from 'viem';
import { computeV4PoolId, computeInfinityPoolId, isInfinity } from '../../../../../domains/swap-aggregator/pool-address';
import type { Pool } from '../../../../../domains/swap-aggregator/types';
import type { SourcePool, SourcePair, PoolSourceRequest } from './types';
export const requestKey = (r: PoolSourceRequest) => JSON.stringify([r.chainId, r.tokenIn.toLowerCase(), r.tokenOut.toLowerCase(), r.marketContext, r.tokenDecimals]);

export const addr = (x: unknown): Address | undefined => typeof x === 'string' && /^0x[\da-f]{40}$/i.test(x) ? x.toLowerCase() as Address : undefined;
export const id = (x: unknown): Hex | undefined => typeof x === 'string' && /^0x(?:[\da-f]{40}|[\da-f]{64})$/i.test(x) ? x.toLowerCase() as Hex : undefined;
export const unique = (xs: readonly Address[]) => [...new Set(xs.map((x) => x.toLowerCase() as Address))].sort();
export const pair = (a: Address, b: Address) => unique([a, b]).join(':');
export const poolId = (p: SourcePool) => `${p.manager ?? ''}:${p.id}`;
export function mergePairs(lists: readonly (readonly SourcePair[])[]): SourcePair[] {
  const result = new Map<string, SourcePair>();
  for (const list of lists) for (const p of list) {
    const tokens = unique([p.token0, p.token1]);
    if (tokens.length === 2) result.set(tokens.join(':'), { token0: tokens[0], token1: tokens[1] });
  }
  return [...result.values()].sort((a, b) => pair(a.token0, a.token1).localeCompare(pair(b.token0, b.token1)));
}
export function keyOf(a: unknown, b: unknown, fee: unknown, spacing: unknown, hook: unknown): Pool['key'] | undefined {
  const currency0 = addr(a), currency1 = addr(b), hooks = addr(hook), f = Number(fee), t = Number(spacing);
  if (!currency0 || !currency1 || currency0 >= currency1 || !hooks || fee == null || spacing == null
    || !Number.isSafeInteger(f) || f < 0 || f > 1_000_000 && f !== 0x800000 || !Number.isSafeInteger(t) || t <= 0 || t > 32767) return;
  return { currency0, currency1, fee: f, tickSpacing: t, hooks };
}
export function validPool(p: SourcePool): boolean {
  if (isInfinity(p.protocol ?? -1)) return !!id(p.id) && p.id.length === 66 && !!p.manager &&
    (!p.infinityKey || p.infinityKey.poolManager === p.manager && computeInfinityPoolId(p.infinityKey) === p.id &&
      p.token0 === p.infinityKey.currency0 && p.token1 === p.infinityKey.currency1);
  return !!id(p.id) && (p.protocol !== 2 || p.id.length === 66)
    && (!p.key || !!p.manager && !!keyOf(p.key.currency0, p.key.currency1, p.key.fee, p.key.tickSpacing, p.key.hooks)
      && computeV4PoolId(p.key) === p.id && p.token0 === p.key.currency0 && p.token1 === p.key.currency1);
}
export function mergePools(lists: readonly (readonly SourcePool[])[]): SourcePool[] {
  const result = new Map<string, SourcePool>(), conflicts = new Set<string>();
  for (const list of lists) for (const pool of list) {
    if (!validPool(pool)) continue;
    const identity = poolId(pool), previous = result.get(identity);
    if (conflicts.has(identity)) continue;
    if (previous && ((previous.token0 && pool.token0 && previous.token0 !== pool.token0)
      || (previous.token1 && pool.token1 && previous.token1 !== pool.token1)
      || (previous.protocol !== undefined && pool.protocol !== undefined && previous.protocol !== pool.protocol))) {
      conflicts.add(identity);result.delete(identity);continue;
    }
    result.set(identity, { ...previous, ...pool, protocol: pool.protocol ?? previous?.protocol,
      token0: pool.token0 ?? previous?.token0, token1: pool.token1 ?? previous?.token1, key: pool.key ?? previous?.key,
      infinityKey: pool.infinityKey ?? previous?.infinityKey,
      fee: pool.fee ?? previous?.fee, sources: [...new Set([...(previous?.sources ?? []), ...pool.sources])],
      queriedTokens: unique([...(previous?.queriedTokens ?? []), ...pool.queriedTokens]),
      observations: [...new Map([...(previous?.observations ?? []), ...pool.observations].map((o) => [`${o.source}:${o.metric}`, o])).values()] });
  }
  return [...result.values()].sort((a, b) => poolId(a).localeCompare(poolId(b)));
}
// Only candidate selection consumes the number; transaction arithmetic remains integer based.
export function usd(p: SourcePool, now = Date.now(), ttl = 30_000): number | undefined {
  const priority = ['subgraph', 'dexscreener', 'geckoterminal', 'goplus'];
  const values = p.observations.filter((o) => o.metric === 'usd' && now >= o.fetchedAt && now - o.fetchedAt < ttl
    && (o.updatedAt === undefined || now >= o.updatedAt && now - o.updatedAt < ttl))
    .sort((a, b) => Number(b.updatedAt !== undefined) - Number(a.updatedAt !== undefined)
      || priority.indexOf(a.source) - priority.indexOf(b.source));
  const n = Number(values[0]?.value);return Number.isFinite(n) && n >= 0 ? n : undefined;
}
export function version(pools: readonly SourcePool[], pairs: readonly SourcePair[] = []): string {
  const identities = pools.map((p) => [poolId(p), p.protocol, p.token0, p.token1, p.key, p.infinityKey, p.fee,
    p.observations.map((o) => [o.source, o.metric, o.value]).sort()]);
  return JSON.stringify(pairs.length ? [identities, pairs] : identities);
}
