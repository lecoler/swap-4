import type { Address } from 'viem';
import { ZERO_ADDRESS } from '../../config/chain-addresses';
import { candidatePoolKey } from './pool-address';
import type { AggregatorDeployment, Candidates, Pool, PoolSnapshot } from './types';
import type { PricePool } from './market-types';

interface Observed { pool: Pool; depth?: bigint; snapshot?: PoolSnapshot; at: number }
const observations = new Map<string, Map<string, Observed>>();
const TTL = 60_000;
export const pricePoolScope = (deployment: AggregatorDeployment):string => `${deployment.chainId}:${deployment.revision}`;
const discoveries = new Map<string, Set<{ tokens: Set<string>; done: Promise<void> }>>();
const listeners = new Map<string, Set<() => void>>();

/** Register before market preparation so simultaneous price reads can reuse the main discovery. */
export function beginPricePoolDiscovery(scope:string, tokens:readonly string[]):() => void {
  let resolve!:() => void;
  const entry = { tokens: new Set(tokens.map((token) => token.toLowerCase())), done: new Promise<void>((done) => { resolve = done; }) };
  const flights = discoveries.get(scope) ?? new Set();flights.add(entry);discoveries.set(scope, flights);
  let finished = false;
  return () => { if (finished) return;finished = true;resolve();flights.delete(entry);if (!flights.size)discoveries.delete(scope); };
}

export async function waitForPricePoolDiscovery(scope:string, token:string, ready?:() => boolean):Promise<void> {
  if (ready?.()) return;
  const flights = [...discoveries.get(scope) ?? []].filter((flight) => flight.tokens.has(token.toLowerCase()));
  if (!flights.length) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await waitForPricePools(scope, ready ?? (() => false), Promise.race([
      Promise.all(flights.map((flight) => flight.done)), new Promise<void>((resolve) => { timer = setTimeout(resolve, 5_000); }),
    ]));
  } finally { if (timer !== undefined) clearTimeout(timer); }
}
/** A usable path can arrive from another quote while a slower fallback is still running. */
export async function waitForPricePools(scope:string, ready:() => boolean, work:Promise<unknown>):Promise<void> {
  if (ready()) return;
  let onPools!:() => void;
  const available = new Promise<void>((resolve) => { onPools = () => { if (ready()) resolve(); }; });
  const callbacks = listeners.get(scope) ?? new Set();callbacks.add(onPools);listeners.set(scope, callbacks);
  try {
    await Promise.race([available, work]);
  } finally {
    callbacks.delete(onPools);if (!callbacks.size)listeners.delete(scope);
  }
}
function remember(revision:string, entries:readonly Observed[]):void {
  let values = observations.get(revision);if (!values) { values = new Map();observations.set(revision, values); }
  for (const value of entries) {
    const key = candidatePoolKey(value.pool), old = values.get(key);
    // A cached price source supplies identity only; it cannot replace fresh measured depth (including zero).
    if (value.depth === undefined && old && Date.now() - old.at < TTL) continue;
    values.set(key, value);
  }
  for (const [key, value] of values) if (Date.now() - value.at > TTL)values.delete(key);
  while (values.size > 2048)values.delete(values.keys().next().value!);
  while (observations.size > 8)observations.delete(observations.keys().next().value!);
  for (const callback of listeners.get(revision) ?? [])callback();
}
export function rememberPricePools(revision:string, candidates:Candidates):void {
  remember(revision, candidates.pools.map((pool, i) => ({ pool, depth: candidates.depths[i], snapshot: candidates.snapshots?.[i], at: Date.now() })));
}
/** Persist only independently selected price sources, never the transaction's amount-dependent winning pools. */
export function capturePricePoolHints(scope:string, tokens:readonly Address[], anchors:readonly Address[], wrapped:Address):Pool[] {
  const selected = new Map<string, Pool>();
  for (const token of tokens) for (const pool of poolPath(scope, token, anchors, wrapped) ?? [])selected.set(candidatePoolKey(pool), pool);
  return [...selected.values()];
}
export function restorePricePoolHints(scope:string, pools:readonly Pool[] | undefined):void {
  // Optional IndexedDB hints are bounded to the two endpoint paths (four pools each).
  if (!Array.isArray(pools) || pools.length > 8) return;
  const valid = pools.filter((p) => p && [0, 1, 2].includes(p.protocol) && p.key
    && [p.source, p.reader, p.pool, p.key.currency0, p.key.currency1, p.key.hooks].every((a) => typeof a === 'string' && /^0x[0-9a-f]{40}$/i.test(a))
    && Number.isInteger(p.key.fee) && p.key.fee >= 0 && p.key.fee < 2 ** 24
    && Number.isInteger(p.key.tickSpacing) && p.key.tickSpacing >= -(2 ** 23) && p.key.tickSpacing < 2 ** 23);
  if (valid.length)remember(scope, valid.map((pool) => ({ pool, at: Date.now() })));
}
export function toPricePool(pool:Pool):PricePool {
  return { protocol: pool.protocol + 1, factory: pool.protocol === 2 ? ZERO_ADDRESS : pool.source, pool: pool.pool,
    manager: pool.protocol === 2 ? pool.source : ZERO_ADDRESS, stateView: pool.reader, key: pool.key };
}
/** Use target-token reserve units across quote currencies, never compare their raw L values. */
export function pricePath(revision:string, token:Address, anchors:readonly Address[], wrapped:Address):readonly PricePool[] | undefined {
  return poolPath(revision, token, anchors, wrapped)?.map(toPricePool);
}
function poolPath(revision:string, token:Address, anchors:readonly Address[], wrapped:Address):readonly Pool[] | undefined {
  const canonical = (a:string) => a.toLowerCase() === ZERO_ADDRESS ? wrapped.toLowerCase() : a.toLowerCase();
  const targets = new Set(anchors.map(canonical));const start = canonical(token);if (targets.has(start)) return [];
  const pairs = new Map<string, Observed>();
  const reserve = (value:Observed, currency:string):bigint | undefined => {
    const s = value.snapshot;if (!s || s.state !== 1) return undefined;
    const zero = canonical(value.pool.key.currency0) === currency;
    if (value.pool.protocol === 0) return zero ? s.reserve0 : s.reserve1;
    if (s.sqrtPriceX96 <= 0n || s.depth <= 0n) return undefined;
    return zero ? s.depth * (1n << 96n) / s.sqrtPriceX96 : s.depth * s.sqrtPriceX96 / (1n << 96n);
  };
  for (const value of observations.get(revision)?.values() ?? []) {
    if (Date.now() - value.at > TTL || value.depth === 0n || value.snapshot && value.snapshot.state !== 1) continue;
    const k = [canonical(value.pool.key.currency0), canonical(value.pool.key.currency1)].sort().join(':');
    const currencies = k.split(':'), old = pairs.get(k), currency = currencies.includes(start) ? start : currencies[0];
    const size = reserve(value, currency), oldSize = old && reserve(old, currency);
    // Legacy depth is a fallback only inside one pair. Identity-only cache hints rank last.
    const bigger = size !== undefined || oldSize !== undefined ? (size ?? -1n) > (oldSize ?? -1n)
      : (value.depth ?? -1n) > (old?.depth ?? -1n);
    if (!old || bigger)pairs.set(k, value);
  }
  const adjacency = new Map<string, Observed[]>();
  for (const value of pairs.values()) for (const currency of new Set([canonical(value.pool.key.currency0), canonical(value.pool.key.currency1)])) {
    const items = adjacency.get(currency) ?? [];items.push(value);adjacency.set(currency, items);
  }
  for (const [currency, items] of adjacency) items.sort((a, b) => {
    const x = reserve(a, currency) ?? -1n, y = reserve(b, currency) ?? -1n;
    return x !== y ? x > y ? -1 : 1 : candidatePoolKey(a.pool).localeCompare(candidatePoolKey(b.pool));
  });
  const outgoing = (here:string) => adjacency.get(here) ?? [];
  // Try each first pool in target-token depth order. A tiny direct pool must not win
  // merely because it appeared first or has fewer hops to a configured price base.
  for (const first of outgoing(start)) {
    const next = canonical(first.pool.key.currency0) === start ? canonical(first.pool.key.currency1) : canonical(first.pool.key.currency0);
    if (next === start) continue;
    if (targets.has(next)) return [first.pool];
    const queue:{ token: string;path: Pool[] }[] = [{ token: next, path: [first.pool] }], seen = new Set([start, next]);
    for (let i = 0;i < queue.length;i++) {
      const item = queue[i];if (item.path.length === 4) continue;
      for (const { pool } of outgoing(item.token)) {
        const a = canonical(pool.key.currency0), b = canonical(pool.key.currency1);
        const next = a === item.token ? b : b === item.token ? a : undefined;if (!next || seen.has(next)) continue;
        const path = [...item.path, pool];if (targets.has(next)) return path;
        seen.add(next);queue.push({ token: next, path });
      }
    }
  }
  return undefined;
}
