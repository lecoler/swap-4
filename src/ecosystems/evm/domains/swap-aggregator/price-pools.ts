import type { Address } from 'viem';
import { ZERO_ADDRESS } from '../../config/chain-addresses';
import { candidatePoolKey } from './pool-address';
import type { Candidates, Pool } from './types';
import type { PricePool } from './market-types';

interface Observed { pool: Pool; depth: bigint; at: number }
const observations = new Map<string, Map<string, Observed>>();
const TTL = 60_000;
export function rememberPricePools(revision:string, candidates:Candidates):void {
  let values = observations.get(revision);if (!values) { values = new Map();observations.set(revision, values); }
  candidates.pools.forEach((pool, i) => {
    const depth = candidates.depths[i];
    if (depth > 0n)values!.set(candidatePoolKey(pool), { pool, depth, at: Date.now() });
  });
  for (const [key, value] of values) if (Date.now() - value.at > TTL)values.delete(key);
  while (values.size > 2048)values.delete(values.keys().next().value!);
  while (observations.size > 8)observations.delete(observations.keys().next().value!);
}
export function toPricePool(pool:Pool):PricePool {
  return { protocol: pool.protocol + 1, factory: pool.protocol === 2 ? ZERO_ADDRESS : pool.source, pool: pool.pool,
    manager: pool.protocol === 2 ? pool.source : ZERO_ADDRESS, stateView: pool.reader, key: pool.key };
}
/** Compare depth only within the same currency pair; then take a shortest anchor path. */
export function pricePath(revision:string, token:Address, anchors:readonly Address[], wrapped:Address):readonly PricePool[] | undefined {
  const canonical = (a:string) => a.toLowerCase() === ZERO_ADDRESS ? wrapped.toLowerCase() : a.toLowerCase();
  const targets = new Set(anchors.map(canonical));const start = canonical(token);if (targets.has(start)) return [];
  const pairs = new Map<string, Observed>();
  for (const value of observations.get(revision)?.values() ?? []) {
    if (Date.now() - value.at > TTL) continue;
    const k = [canonical(value.pool.key.currency0), canonical(value.pool.key.currency1)].sort().join(':');
    const old = pairs.get(k);if (!old || value.depth > old.depth)pairs.set(k, value);
  }
  const queue:{ token: string;path: PricePool[] }[] = [{ token: start, path: [] }], seen = new Set([start]);
  for (let i = 0;i < queue.length;i++) {
    const item = queue[i];if (item.path.length === 4) continue;
    for (const { pool } of pairs.values()) {
      const a = canonical(pool.key.currency0), b = canonical(pool.key.currency1);
      const next = a === item.token ? b : b === item.token ? a : undefined;if (!next || seen.has(next)) continue;
      const path = [...item.path, toPricePool(pool)];if (targets.has(next)) return path;
      seen.add(next);queue.push({ token: next, path });
    }
  }
  return undefined;
}
