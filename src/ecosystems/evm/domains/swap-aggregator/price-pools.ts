import type { Address } from 'viem';
import { ZERO_ADDRESS } from '../../config/chain-addresses';
import { candidatePoolKey, isManagerPool, isInfinity } from './pool-address';
import type { AggregatorDeployment, Candidates, Pool, PoolSnapshot } from './types';
import type { PricePool } from './market-types';

interface Observed { pool: Pool; depth?: bigint; snapshot?: PoolSnapshot; at: number }
const observations = new Map<string, Map<string, Observed>>();
const TTL = 60_000;
interface PriceSourceMetadata { pool: Pool; marketTokens?: readonly Address[]; liquidityUsd?: number }
const metadata = new Map<string, Map<string, PriceSourceMetadata & { at: number; marketAt?: number; liquidityAt?: number }>>();
/** Optional ranking evidence only. A pool still needs a successful chain observation. */
export function rememberPriceSourceMetadata(scope:string, entries:readonly PriceSourceMetadata[]):void {
  let values = metadata.get(scope);if (!values) { values = new Map();metadata.set(scope, values); }
  for (const entry of entries) {
    const key = candidatePoolKey(entry.pool), old = values.get(key);
    if (entry.marketTokens?.length) for (const [otherKey, other] of values) if (otherKey !== key && other.marketTokens?.length)
      other.marketTokens = other.marketTokens.filter((token) => !entry.marketTokens!.some((t) => t.toLowerCase() === token.toLowerCase()));
    values.set(key, { ...old, ...entry, marketTokens: entry.marketTokens ?? old?.marketTokens, at: Date.now(),
      marketAt: entry.marketTokens !== undefined ? Date.now() : old?.marketAt,
      liquidityAt: 'liquidityUsd' in entry ? Date.now() : old?.liquidityAt });
  }
  for (const [key, value] of values) if (Date.now() - value.at > TTL)values.delete(key);
  while (values.size > 2048)values.delete(values.keys().next().value!);
  while (metadata.size > 8)metadata.delete(metadata.keys().next().value!);
  for (const callback of listeners.get(scope) ?? [])callback();
}
export const pricePoolScope = (deployment: AggregatorDeployment):string => `${deployment.chainId}:${deployment.revision}`;
const discoveries = new Map<string, Set<{ tokens: Set<string>; done: Promise<void> }>>();
const listeners = new Map<string, Set<() => void>>();
export function subscribePricePools(scope:string, listener:() => void):() => void {
  const callbacks = listeners.get(scope) ?? new Set();callbacks.add(listener);listeners.set(scope, callbacks);
  return () => { callbacks.delete(listener);if (!callbacks.size)listeners.delete(scope); };
}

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
    if (old && old.at > value.at) continue;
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
/** Backend candidates carry the existing observation time; receipt never renews depth freshness. */
export function rememberCandidatePricePools(revision:string, pools:readonly Pool[], states:readonly { snapshot:PoolSnapshot; observedAt:number }[]):void {
  if (pools.length !== states.length) throw new Error('CANDIDATE_STATE_LENGTH');
  remember(revision, pools.map((pool, i) => ({ pool, depth:states[i].snapshot.depth, snapshot:states[i].snapshot, at:states[i].observedAt })));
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
  const valid = pools.filter((p) => p && [0, 1, 2, 4, 5].includes(p.protocol) && p.key && (!isInfinity(p.protocol) || p.infinityKey)
    && [p.source, p.reader, p.pool, p.key.currency0, p.key.currency1, p.key.hooks].every((a) => typeof a === 'string' && /^0x[0-9a-f]{40}$/i.test(a))
    && Number.isInteger(p.key.fee) && p.key.fee >= 0 && p.key.fee < 2 ** 24
    && Number.isInteger(p.key.tickSpacing) && p.key.tickSpacing >= -(2 ** 23) && p.key.tickSpacing < 2 ** 23);
  if (valid.length)remember(scope, valid.map((pool) => ({ pool, at: Date.now() })));
}
export function toPricePool(pool:Pool):PricePool {
  return { protocol: pool.protocol === 3 ? 7 : pool.protocol + 1, factory: isManagerPool(pool.protocol) ? ZERO_ADDRESS : pool.source, pool: pool.pool,
    manager: isManagerPool(pool.protocol) ? pool.source : ZERO_ADDRESS, stateView: pool.reader, key: pool.key,
    ...(pool.infinityKey ? { parameters: pool.infinityKey.parameters } : {}) };
}
/** Use target-token reserve units across quote currencies, never compare their raw L values. */
export function pricePath(revision:string, token:Address, anchors:readonly Address[], wrapped:Address, excluded:readonly Address[] = []):readonly PricePool[] | undefined {
  return poolPath(revision, token, anchors, wrapped, excluded)?.map(toPricePool);
}
/** Only selected on-chain state invalidates a price. A repeated read or unrelated pool does not. */
export function pricePathState(scope:string, path:readonly PricePool[] | undefined):string {
  const identity = (p:PricePool) => [p.protocol, p.factory, p.pool, p.manager, p.stateView, p.key.currency0,
    p.key.currency1, p.key.fee, p.key.tickSpacing, p.key.hooks, p.parameters ?? ''].join(':').toLowerCase();
  const selected = new Set(path?.map(identity));
  const states = new Map<string, PoolSnapshot | undefined>();
  for (const value of observations.get(scope)?.values() ?? []) {
    const key = identity(toPricePool(value.pool));
    if (selected.has(key)) states.set(key, value.snapshot);
  }
  return JSON.stringify(path?.map((p) => states.get(identity(p)) ?? null) ?? null,
    (_key, value) => typeof value === 'bigint' ? value.toString() : value);
}
function poolPath(revision:string, token:Address, anchors:readonly Address[], wrapped:Address, excluded:readonly Address[] = []):readonly Pool[] | undefined {
  const canonical = (a:string) => a.toLowerCase() === ZERO_ADDRESS ? wrapped.toLowerCase() : a.toLowerCase();
  const targets = new Set(anchors.map(canonical));const start = canonical(token);if (targets.has(start)) return [];
  const evidence = (v:Observed) => { const m = metadata.get(revision)?.get(candidatePoolKey(v.pool));return m && Date.now() >= m.at && Date.now() - m.at < TTL ? m : undefined; };
  const reserve = (value:Observed, currency:string):bigint | undefined => {
    const s = value.snapshot;if (!s || s.state !== 1) return undefined;
    const zero = canonical(value.pool.key.currency0) === currency;
    if (value.pool.protocol === 0) return zero ? s.reserve0 : s.reserve1;
    if (s.sqrtPriceX96 <= 0n || s.depth <= 0n) return undefined;
    return zero ? s.depth * (1n << 96n) / s.sqrtPriceX96 : s.depth * s.sqrtPriceX96 / (1n << 96n);
  };
  const usd = (m:ReturnType<typeof evidence>) => m?.liquidityAt !== undefined && Date.now() - m.liquidityAt < TTL
    && m.liquidityUsd !== undefined && Number.isFinite(m.liquidityUsd) && m.liquidityUsd >= 0 ? m.liquidityUsd : undefined;
  const usable = [...observations.get(revision)?.values() ?? []].filter((value) => Date.now() - value.at <= TTL
    && value.depth !== 0n && (!value.snapshot || value.snapshot.state === 1));
  const blocked = new Set(excluded.map(canonical));
  const maxHops = 4, maxExpansions = 4096;
  const other = (value:Observed, currency:string) => canonical(value.pool.key.currency0) === currency
    ? canonical(value.pool.key.currency1) : canonical(value.pool.key.currency0);
  const graph = (entries:Iterable<Observed>):Map<string, Observed[]> => {
    const result = new Map<string, Observed[]>();
    for (const value of entries) {
      const currencies = new Set([canonical(value.pool.key.currency0), canonical(value.pool.key.currency1)]);
      if ([...currencies].some((currency) => blocked.has(currency))) continue;
      for (const currency of currencies) {
        const items = result.get(currency) ?? [];items.push(value);result.set(currency, items);
      }
    }
    return result;
  };
  const pairKey = (value:Observed) => [canonical(value.pool.key.currency0), canonical(value.pool.key.currency1)].sort().join(':');
  const availablePairs = new Map<string, Observed[]>();
  for (const value of usable) {
    if (blocked.has(canonical(value.pool.key.currency0)) || blocked.has(canonical(value.pool.key.currency1))) continue;
    const key = pairKey(value), items = availablePairs.get(key) ?? [];items.push(value);availablePairs.set(key, items);
  }
  // Traverse currency connections once; multiple fees or venues on the same
  // edge must not consume the scan budget repeatedly.
  const candidates = graph([...availablePairs.values()].map((items) => items[0])), anchored = new Set<string>();let scanned = 0, truncated = false;
  for (const [currency, items] of candidates)items.sort((a, b) => other(a, currency).localeCompare(other(b, currency)));
  // Establish one comparable basis before pruning duplicate pairs. Only edges
  // on an anchored, non-cyclic path count; dead ends cannot spoil USD coverage.
  const collect = (here:string, path:Observed[], seen:Set<string>):void => {
    if (targets.has(here)) { for (const value of path)anchored.add(pairKey(value));return; }
    if (path.length === maxHops) return;
    for (const value of candidates.get(here) ?? []) {
      const next = other(value, here);if (seen.has(next)) continue;
      if (scanned === maxExpansions) { truncated = true;return; }scanned++;
      collect(next, [...path, value], new Set([...seen, next]));
    }
  };
  collect(start, [], new Set([start]));
  // Partial HTTP coverage cannot demote a deeper locally observed bridge.
  // A bounded scan that stops early also cannot establish complete USD evidence.
  const comparableUsd = !truncated && anchored.size > 0 && [...anchored].every((key) =>
    availablePairs.get(key)!.every((value) => usd(evidence(value)) !== undefined));
  const compare = (a:Observed, b:Observed, currency:string):number => {
    const x = evidence(a), y = evidence(b);
    const market = (m:ReturnType<typeof evidence>) => m?.marketAt !== undefined && Date.now() - m.marketAt < TTL
      && m.marketTokens?.some((t) => canonical(t) === currency);
    const marketA = !!market(x), marketB = !!market(y);
    if (marketA !== marketB) return marketA ? -1 : 1;
    const usdA = usd(x), usdB = usd(y);
    if (comparableUsd) {
      if ((usdA ?? -1) !== (usdB ?? -1)) return (usdA ?? -1) > (usdB ?? -1) ? -1 : 1;
    }
    const sizeA = reserve(a, currency), sizeB = reserve(b, currency);
    if (sizeA !== undefined || sizeB !== undefined) {
      if ((sizeA ?? -1n) !== (sizeB ?? -1n)) return (sizeA ?? -1n) > (sizeB ?? -1n) ? -1 : 1;
    } else if ((a.depth ?? -1n) !== (b.depth ?? -1n)) return (a.depth ?? -1n) > (b.depth ?? -1n) ? -1 : 1;
    if (!comparableUsd && (usdA ?? -1) !== (usdB ?? -1)) return (usdA ?? -1) > (usdB ?? -1) ? -1 : 1;
    return candidatePoolKey(a.pool).localeCompare(candidatePoolKey(b.pool));
  };
  const adjacency = new Map<string, Observed[]>();
  // Each direction retains one venue. Rank its reserve in the currency
  // entering that hop, rather than an arbitrary currency from the pair key.
  for (const [key, venues] of availablePairs) for (const currency of key.split(':')) {
    const selected = venues.reduce((best, value) => compare(value, best, currency) < 0 ? value : best);
    const items = adjacency.get(currency) ?? [];items.push(selected);adjacency.set(currency, items);
  }
  for (const [currency, items] of adjacency) items.sort((a, b) => compare(a, b, currency));
  const outgoing = (here:string) => adjacency.get(here) ?? [];
  // Compare every hop's reserve in the starting currency. A large first pool
  // cannot hide a tiny USD pool farther along a reference bridge.
  type Fraction = { numerator: bigint; denominator: bigint };
  type RankedPath = { pools: Pool[]; capacity: Fraction; usdCapacity: number; market: boolean };
  const greater = (a:Fraction, b:Fraction) => a.numerator * b.denominator > b.numerator * a.denominator;
  let best:RankedPath | undefined, fallback:Pool[] | undefined, marketFallback:Pool[] | undefined, expanded = 0;
  const visit = (here:string, path:Pool[], seen:Set<string>, rate:Fraction, capacity?:Fraction, measured = true, market = false, usdCapacity = Infinity):void => {
    if (targets.has(here)) {
      if (!fallback) fallback = path;
      if (market && !marketFallback) marketFallback = path;
      if (measured && capacity && (!best || Number(market) > Number(best.market)
        || market === best.market && (comparableUsd && usdCapacity !== best.usdCapacity
          ? usdCapacity > best.usdCapacity : greater(capacity, best.capacity)))) best = { pools: path, capacity, usdCapacity, market };
      return;
    }
    // Reserve and USD bottlenecks only decrease along a path, so a branch
    // already below the best comparable path cannot improve it. Both scans
    // also cap actual expansions to bound CPU for dense observed graphs.
    if (path.length === maxHops || measured && capacity && best && Number(market) <= Number(best.market)
      && (market !== best.market || (comparableUsd && usdCapacity !== best.usdCapacity
        ? usdCapacity < best.usdCapacity : !greater(capacity, best.capacity)))) return;
    for (const observed of outgoing(here)) {
      const { pool } = observed, next = other(observed, here);
      if (seen.has(next)) continue;
      if (expanded === maxExpansions) return;expanded++;
      const input = reserve(observed, here), output = reserve(observed, next), known = measured && input !== undefined && output !== undefined && input > 0n && output > 0n;
      let nextRate = rate, nextCapacity = capacity;
      if (known) {
        const value = { numerator: input * rate.numerator, denominator: rate.denominator };
        if (!nextCapacity || greater(nextCapacity, value)) nextCapacity = value;
        nextRate = { numerator: rate.numerator * input, denominator: rate.denominator * output };
      }
      const evidenceForPool = evidence(observed);
      const firstMarket = path.length ? market : !!(evidenceForPool?.marketAt !== undefined && Date.now() - evidenceForPool.marketAt < TTL
        && evidenceForPool.marketTokens?.some((token) => canonical(token) === start));
      visit(next, [...path, pool], new Set([...seen, next]), nextRate, nextCapacity, known, firstMarket,
        Math.min(usdCapacity, usd(evidenceForPool) ?? Infinity));
    }
  };
  visit(start, [], new Set([start, ...excluded.map(canonical)]), { numerator: 1n, denominator: 1n });
  return marketFallback && !best?.market ? marketFallback : best?.pools ?? fallback;
}
