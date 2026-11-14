import { encodeAbiParameters, keccak256, parseAbiParameters, type Address, type Hex } from 'viem';
import { ZERO_ADDRESS } from '../../config/chain-addresses';
import { poolIdentity, INFINITY_HOP, isInfinity } from './pool-address';
import type { Boundary, RouteSearchRequest, QuoteLeg, RouteGraph } from './types';
import { matchesCommonRoutePrefix } from './route-policy';
import { METRIC_HOP } from './metric';

export interface RouteEdge { leg: QuoteLeg; id: Hex; largest: boolean; poolIndex?: number }
type Edge = RouteEdge;
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const key = (address: Address) => address.toLowerCase();
const V4_HOP = parseAbiParameters('((address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks) key,bytes hookData)');
const boundaryIdentity = (b: Boundary): Hex => b.internalMarket
  ? keccak256(encodeAbiParameters(parseAbiParameters('address,address,address,bytes'), [b.adapter, b.tokenIn, b.tokenOut, b.data])) : poolIdentity(b.pool);
export const matchesBoundary = (e: Edge, b: Boundary) => same(e.id, boundaryIdentity(b)) && same(e.leg.tokenIn, b.tokenIn) && same(e.leg.tokenOut, b.tokenOut);
const matches = matchesBoundary;

/** Enumerates complete forward routes locally; fees and segment construction stay in the quoter. */
export function createRouteEdges(request: RouteSearchRequest, check: () => void = () => {}): RouteEdge[] {
  const { candidates: c, bindings } = request;
  if (bindings.length !== c.pools.length || c.maxHops <= 0n) throw new Error('AGGREGATOR_INVALID_ROUTE_INPUT');
  if (same(c.tokenIn, c.tokenOut)) return [];
  const largest = new Set(request.largestPoolIds.map((id) => id.toLowerCase()));
  const edges: Edge[] = [];
  const seenEdges = new Set<string>();
  const add = (edge: Edge) => {
    if (request.allowLeg && !request.allowLeg(edge.leg)) return;
    const identity = `${edge.id.toLowerCase()}:${key(edge.leg.tokenIn)}:${key(edge.leg.tokenOut)}`;
    if (!seenEdges.has(identity)) { seenEdges.add(identity); edges.push(edge); }
  };
  for (let i = 0; i < c.pools.length; i++) {
    check();
    const pool = c.pools[i], binding = bindings[i], id = poolIdentity(pool);
    for (const reverse of [false, true]) {
      const data = pool.protocol === 0 ? encodeAbiParameters(parseAbiParameters('address'), [pool.pool])
        : pool.protocol === 1 ? encodeAbiParameters(parseAbiParameters('address,uint24'), [pool.pool, pool.key.fee])
          : pool.protocol === 3 ? encodeAbiParameters(METRIC_HOP, [{ pool: pool.pool, extensionData: '0x' }])
          : isInfinity(pool.protocol) ? encodeAbiParameters(INFINITY_HOP, [{ key: pool.infinityKey!, hookData: reverse ? binding.reverseHookData : binding.forwardHookData }])
            : encodeAbiParameters(V4_HOP, [{ key: pool.key, hookData: reverse ? binding.reverseHookData : binding.forwardHookData }]);
      add({ id, poolIndex: i, largest: largest.has(id.toLowerCase()), leg: {
        tokenIn: reverse ? pool.key.currency1 : pool.key.currency0, tokenOut: reverse ? pool.key.currency0 : pool.key.currency1,
        adapter: binding.adapter, protocol: pool.protocol, data, context: reverse ? binding.reverseContext : binding.forwardContext,
      } });
    }
  }
  for (const boundary of [c.first, c.last]) if (boundary.enabled && boundary.internalMarket) {
    add({ id: boundaryIdentity(boundary), largest: true, leg: { tokenIn: boundary.tokenIn, tokenOut: boundary.tokenOut,
      adapter: boundary.adapter, data: boundary.data, context: '0x', protocol: 3 } });
  }
  if (!same(c.wrappedNative, ZERO_ADDRESS)) for (const [from, to] of [[ZERO_ADDRESS, c.wrappedNative], [c.wrappedNative, ZERO_ADDRESS]] as const) {
    add({ id: `0x${'0'.repeat(64)}`, largest: true, leg: { tokenIn: from, tokenOut: to, adapter: ZERO_ADDRESS, data: '0x', context: '0x', protocol: 0 } });
  }
  return edges;
}

export function matchesCurrencyPath(route: readonly QuoteLeg[], candidates: RouteGraph): boolean {
  if (!matchesCurrencyPrefix(route, { ...candidates, currencyPaths: undefined })) return false;
  if (!candidates.currencyPaths) return true;
  const swaps = route.filter((leg) => !same(leg.adapter, ZERO_ADDRESS));
  const middle = swaps.slice(candidates.first.enabled ? 1 : 0, candidates.last.enabled ? -1 : undefined);
  const normalize = (a: Address) => same(a, ZERO_ADDRESS) ? candidates.wrappedNative.toLowerCase() : a.toLowerCase();
  const start = candidates.first.enabled ? candidates.first.tokenOut : candidates.tokenIn;
  const path = [normalize(start), ...middle.map((leg) => normalize(leg.tokenOut))].filter((a, i, list) => !i || a !== list[i - 1]);
  return candidates.currencyPaths.some((allowed) => allowed.length === path.length && allowed.every((a, i) => a.toLowerCase() === path[i]));
}
/** Prune illegal prefixes before beam ranking; an invalid recombination must not displace a valid route. */
export function matchesCurrencyPrefix(route: readonly QuoteLeg[], c: RouteGraph, reverse = false): boolean {
  if (!matchesCommonRoutePrefix([reverse ? c.tokenOut : c.tokenIn, ...route.map((l) => reverse ? l.tokenIn : l.tokenOut)], c, reverse)) return false;
  if (!c.currencyPaths) return true;
  const normalize = (a: Address) => (same(a, ZERO_ADDRESS) ? c.wrappedNative : a).toLowerCase();
  const compact = (path: string[]) => path.filter((a, i) => !i || a !== path[i - 1]);
  const actual = compact([normalize(reverse ? c.tokenOut : c.tokenIn), ...route.map((l) => normalize(reverse ? l.tokenIn : l.tokenOut))]);
  return c.currencyPaths.some((path) => {
    const full = compact([...(c.first.enabled ? [normalize(c.tokenIn)] : []), ...path.map(normalize),
      ...(c.last.enabled ? [normalize(c.tokenOut)] : [])]);
    if (reverse) full.reverse();
    return actual.length <= full.length && actual.every((a, i) => a === full[i]);
  });
}
export function enumerateCompleteRoutes(request: RouteSearchRequest, options: { maximumRoutes?: number; largestOnly?: boolean; candidates?: RouteGraph; allInteriorPools?: boolean; shortestFirst?: boolean } = {}): QuoteLeg[][] {
  const c = request.candidates, edges = createRouteEdges(request);
  const constraints = options.candidates ?? c;
  if (same(c.tokenIn, c.tokenOut)) return [];
  const outgoing = new Map<string, Edge[]>();
  const distances = new Map<string, number>([[key(c.tokenOut), 0]]);
  for (const edge of edges) {
    const from = key(edge.leg.tokenIn);
    const adjacent = outgoing.get(from) ?? []; adjacent.push(edge); outgoing.set(from, adjacent);
  }
  // Lower bounds prune dead ends without excluding valid simple routes. Wraps cost zero hops.
  for (let pass = 0; pass <= outgoing.size; pass++) {
    let changed = false;
    for (const { leg } of edges) {
      const distance = distances.get(key(leg.tokenOut));
      if (distance === undefined) continue;
      const next = distance + (same(leg.adapter, ZERO_ADDRESS) ? 0 : 1);
      if (next < (distances.get(key(leg.tokenIn)) ?? Infinity)) { distances.set(key(leg.tokenIn), next); changed = true; }
    }
    if (!changed) break;
  }
  const routes: QuoteLeg[][] = [], path: Edge[] = [], swaps: Edge[] = [];
  const visited = new Set([key(c.tokenIn)]), usedPools = new Set<string>();
  let maximum = Number(c.maxHops);
  const visit = (here: Address) => {
    if (routes.length >= (options.maximumRoutes ?? Infinity)) return;
    if (same(here, c.tokenOut)) {
      if (options.shortestFirst && swaps.length !== maximum) return;
      if (c.last.enabled && (!swaps.length || !matches(swaps[swaps.length - 1], c.last))) return;
      const route = path.map((edge) => edge.leg);
      if (matchesCurrencyPath(route, constraints)) routes.push(route); return;
    }
    for (const edge of outgoing.get(key(here)) ?? []) {
      if (options.largestOnly && !edge.largest && !(c.first.enabled && matches(edge, c.first)) && !(c.last.enabled && matches(edge, c.last))) continue;
      const { leg } = edge, swap = !same(leg.adapter, ZERO_ADDRESS), to = key(leg.tokenOut), id = edge.id.toLowerCase();
      if (visited.has(to) || (swap && usedPools.has(id))) continue;
      const count = swaps.length + (swap ? 1 : 0);
      if (count > maximum || (distances.get(to) ?? Infinity) > maximum - count) continue;
      if (swap && swaps.length === 0 && c.first.enabled && !matches(edge, c.first)) continue;
      // A previous swap becomes an interior leg only when another swap follows it.
      if (!options.allInteriorPools && swap && swaps.length >= 2 && !swaps[swaps.length - 1].largest) continue;
      visited.add(to); path.push(edge);
      if (swap) { swaps.push(edge); usedPools.add(id); }
      if (matchesCurrencyPrefix(path.map((e) => e.leg), constraints)) visit(leg.tokenOut);
      if (swap) { swaps.pop(); usedPools.delete(id); }
      path.pop(); visited.delete(to);
    }
  };
  if (options.shortestFirst) {
    // Iterative hop limits keep a long branch's pool combinations from filling
    // the fast budget before an already-known direct/short route is visited.
    // Wraps remain zero-hop; all existing boundary/prefix checks still apply.
    for (maximum = 0; maximum <= Number(c.maxHops) && routes.length < (options.maximumRoutes ?? Infinity); maximum++) visit(c.tokenIn);
  } else visit(c.tokenIn);
  return routes;
}
