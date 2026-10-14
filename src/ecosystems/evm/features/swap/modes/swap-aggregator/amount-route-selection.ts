import type { Address } from 'viem';
import { ZERO_ADDRESS } from '../../../../config/chain-addresses';
import { createRouteEdges, enumerateCompleteRoutes, matchesBoundary, matchesCurrencyPath, matchesCurrencyPrefix, type RouteEdge } from '../../../../domains/swap-aggregator/route-enumeration';
import type { Candidates, Pool, PoolSnapshot, RouteSelector } from '../../../../domains/swap-aggregator/types';
import { isInfinity } from '../../../../domains/swap-aggregator/pool-address';

export const AMOUNT_ROUTE_POLICY = { routes: 8, unmodelledAlternatives: 8, baselineRoutes: 6, beamPerCurrency: 4, unknownPerCurrency: 2, expansions: 20_000 } as const;
const Q96 = 1n << 96n, PIPS = 1_000_000n;
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const ceil = (a: bigint, b: bigint) => (a + b - 1n) / b;

/** Indicative only: no initialized-tick scan, Hook execution, transfer-tax or service-fee inference. */
export function estimatePoolAmount(pool: Pool, s: PoolSnapshot | undefined, tokenIn: Address, amount: bigint,
  eo: boolean, v2Fee?: number): bigint | undefined {
  if (!s || s.state !== 1 || amount <= 0n || amount >= 1n << 256n) return undefined;
  // Infinity's protocol fee and Bin liquidity use different units; leave it to the actual adapter quote.
  if (isInfinity(pool.protocol)) return undefined;
  if (pool.protocol === 2 && (!same(pool.key.hooks, ZERO_ADDRESS) || pool.key.fee === 0x800000)) return undefined;
  const zeroForOne = same(tokenIn, pool.key.currency0);
  let x: bigint, y: bigint;
  if (pool.protocol === 0) { x = s.reserve0; y = s.reserve1; } else {
    if (s.sqrtPriceX96 <= 0n || s.depth <= 0n) return undefined;
    x = s.depth * Q96 / s.sqrtPriceX96; y = s.depth * s.sqrtPriceX96 / Q96;
  }
  if (!zeroForOne) [x, y] = [y, x];
  const lp = pool.protocol === 0 ? v2Fee : pool.protocol === 1 ? pool.key.fee : s.lpFee;
  if (lp === undefined || !Number.isInteger(lp) || lp < 0 || lp >= 1_000_000 || x <= 0n || y <= 0n) return undefined;
  const protocol = pool.protocol === 2 ? BigInt(zeroForOne ? s.protocolFee & 0xfff : s.protocolFee >>> 12) : 0n;
  if (protocol > 1000n) return undefined;
  const fee = BigInt(lp) + protocol - BigInt(lp) * protocol / PIPS, retained = PIPS - fee;
  if (retained <= 0n) return undefined;
  if (eo) return amount >= y ? undefined : ceil(x * amount * PIPS, (y - amount) * retained);
  const paid = amount * retained;
  return paid * y / (x * PIPS + paid);
}

interface State {
  here: string; path: RouteEdge[]; coins: Set<string>; pools: Set<string>;
  swaps: number; amount?: bigint; baseline: boolean;
  beforeEnd?: bigint;
}
const identity = (s: State) => s.path.map((e) => `${e.id}:${e.leg.tokenIn.toLowerCase()}`).join('/');
const endPool = (s:State) => [...s.path].reverse().find((e) => !same(e.leg.adapter, ZERO_ADDRESS));
const endIdentity = (s:State) => endPool(s)?.id ?? '';

/** Beam states are compared only in the SAME currency. EI propagates forward, EO backward. */
export function createAmountRouteSelector(v2Fees: Readonly<Record<string, number>>): RouteSelector {
  return (request, candidates: Candidates, eo) => {
    const c = request.candidates, edges = createRouteEdges(request);
    const start = (eo ? c.tokenOut : c.tokenIn).toLowerCase(), goal = (eo ? c.tokenIn : c.tokenOut).toLowerCase();
    const first = eo ? c.last : c.first, last = eo ? c.first : c.last;
    const maximum = Number(c.maxHops);
    if (!Number.isSafeInteger(maximum) || maximum < 1 || maximum > 4) throw new Error('AGGREGATOR_AMOUNT_ROUTE_HOPS');
    if (start === goal) return { routes: [], pruned: false };
    // Ordinary routes retain their budget. Unmodelled endpoints get a bounded
    // extra bridge comparison through the same gas-paged quoter.
    // Enumerate baseline routes separately: a price model must not silently drop
    // a valid Hook/tick-crossing route while pruning its intermediate beam states.
    const baselineRoutes = enumerateCompleteRoutes(request, { largestOnly: true, maximumRoutes: AMOUNT_ROUTE_POLICY.routes + 1 });
    const unmodelled = (e:RouteEdge) => {
      const p = e.poolIndex === undefined ? undefined : candidates.pools[e.poolIndex];
      return !same(e.leg.adapter, ZERO_ADDRESS) && (e.leg.context !== '0x' || !p || isInfinity(p.protocol) ||
        p.protocol === 2 && (!same(p.key.hooks, ZERO_ADDRESS) || p.key.fee === 0x800000));
    };
    const unknownEndpoints = new Set(edges.filter((e) => unmodelled(e) &&
      same(eo ? e.leg.tokenIn : e.leg.tokenOut, goal)).map((e) => e.id));
    const routeBudget = AMOUNT_ROUTE_POLICY.routes + Math.min(AMOUNT_ROUTE_POLICY.unmodelledAlternatives, unknownEndpoints.size);
    const unmodelledEnd = (s:State) => {
      const edge = endPool(s);return !!edge && unmodelled(edge);
    };
    const adjacent = new Map<string, RouteEdge[]>(), distance = new Map([[goal, 0]]);
    const from = (e: RouteEdge) => (eo ? e.leg.tokenOut : e.leg.tokenIn).toLowerCase();
    const to = (e: RouteEdge) => (eo ? e.leg.tokenIn : e.leg.tokenOut).toLowerCase();
    for (const e of edges) { const list = adjacent.get(from(e)) ?? []; list.push(e); adjacent.set(from(e), list); }
    for (let pass = 0; pass <= adjacent.size; pass++) {
      let changed = false;
      for (const e of edges) {
        const next = (distance.get(to(e)) ?? Infinity) + Number(!same(e.leg.adapter, ZERO_ADDRESS));
        if (next < (distance.get(from(e)) ?? Infinity)) { distance.set(from(e), next); changed = true; }
      }
      if (!changed) break;
    }
    const compare = (a: State, b: State) => {
      if (a.amount !== undefined && b.amount !== undefined && a.amount !== b.amount) return (eo ? a.amount < b.amount : a.amount > b.amount) ? -1 : 1;
      if ((a.amount === undefined) !== (b.amount === undefined)) return a.amount === undefined ? 1 : -1;
      if (a.amount === undefined && b.amount === undefined && (a.beforeEnd === undefined) !== (b.beforeEnd === undefined))
        return a.beforeEnd === undefined ? 1 : -1;
      if (a.amount === undefined && b.amount === undefined && endIdentity(a) === endIdentity(b)
        && a.beforeEnd !== undefined && b.beforeEnd !== undefined && a.beforeEnd !== b.beforeEnd)
        return (eo ? a.beforeEnd < b.beforeEnd : a.beforeEnd > b.beforeEnd) ? -1 : 1;
      return a.swaps - b.swaps || identity(a).localeCompare(identity(b));
    };
    let pruned = false, expanded = 0;
    const compact = (states: State[], final = false): State[] => {
      states.sort(compare);
      const unique = [...new Map(states.map((s) => [identity(s), s])).values()];
      const result: State[] = [];
      const push = (s: State | undefined) => { if (s && !result.includes(s)) result.push(s); };
      const capacity = final ? routeBudget : AMOUNT_ROUTE_POLICY.beamPerCurrency + AMOUNT_ROUTE_POLICY.unknownPerCurrency;
      if (!final) push(unique.find((s) => s.baseline));
      push(unique[0]);
      // A Hook in the bridge must not consume all unknown slots on behalf of one
      // ordinary endpoint pool. Reserve distinct unmodelled endpoint markets.
      const unknown = final ? unique.filter((s, i, all) => unmodelledEnd(s) && all.findIndex((v) => unmodelledEnd(v) && endIdentity(v) === endIdentity(s)) === i)
        : unique.filter((s) => s.amount === undefined);
      for (const s of final ? unknown : unknown.slice(0, AMOUNT_ROUTE_POLICY.unknownPerCurrency)) {
        if (final && result.some((other) => endIdentity(other) === endIdentity(s))) continue;
        if (result.length >= capacity) break; push(s);
      }
      if (final) for (const s of unique) {
        if (result.length >= capacity) break;
        if (!result.some((other) => endIdentity(other) === endIdentity(s)))push(s);
      }
      // A tick-free model can greatly overvalue a long bridge. For an endpoint
      // whose Hook cannot be modelled, also quote its shortest bridge instead
      // of spending all remaining slots on variants of the optimistic bridge.
      if (final) for (const end of new Set(unknown.map(endIdentity))) {
        if (result.length >= capacity) break;
        const variants = unique.filter((s) => endIdentity(s) === end);
        variants.sort((a, b) => a.swaps - b.swaps || compare(a, b));push(variants[0]);
      }
      if (result.length < capacity) push(unique.find((s) => s.baseline));
      for (const s of unique) { if (result.length >= capacity) break; push(s); }
      if (result.length < unique.length) pruned = true;
      return result.sort(compare);
    };
    let frontier: State[] = [{ here: start, path: [], coins: new Set([start]), pools: new Set(), swaps: 0, amount: request.amount, baseline: true }];
    let completed: State[] = [];
    // A simple route can use at most one native/wrapped conversion (both currencies become visited).
    for (let round = 0; round <= maximum && frontier.length; round++) {
      const groups = new Map<string, State[]>();
      for (const state of frontier) for (const edge of adjacent.get(state.here) ?? []) {
        if (++expanded > AMOUNT_ROUTE_POLICY.expansions) { pruned = true; break; }
        const destination = to(edge), swap = !same(edge.leg.adapter, ZERO_ADDRESS), id = edge.id.toLowerCase();
        if (state.coins.has(destination) || swap && state.pools.has(id)) continue;
        const swaps = state.swaps + Number(swap);
        if (swaps > maximum || (distance.get(destination) ?? Infinity) > maximum - swaps) continue;
        if (swap && state.swaps === 0 && first.enabled && !matchesBoundary(edge, first)) continue;
        if (!matchesCurrencyPrefix([...state.path.map((e) => e.leg), edge.leg], c, eo)) continue;
        let amount = state.amount;
        if (swap && amount !== undefined) {
          const pool = edge.poolIndex === undefined ? undefined : candidates.pools[edge.poolIndex];
          amount = pool && edge.leg.context === '0x' ? estimatePoolAmount(pool, candidates.snapshots?.[edge.poolIndex!],
            edge.leg.tokenIn, amount, eo, v2Fees[pool.source.toLowerCase()]) : undefined;
          if (amount === 0n) amount = undefined;
        }
        const next: State = { here: destination, swaps, amount, path: [...state.path, edge],
          beforeEnd: swap ? state.amount : state.beforeEnd,
          coins: new Set([...state.coins, destination]), pools: new Set(swap ? [...state.pools, id] : state.pools),
          baseline: state.baseline && (!swap || edge.largest || first.enabled && matchesBoundary(edge, first) || last.enabled && matchesBoundary(edge, last)) };
        if (destination === goal) {
          const swapsInPath = next.path.filter((e) => !same(e.leg.adapter, ZERO_ADDRESS));
          const end = swapsInPath[swapsInPath.length - 1];
          if ((!last.enabled || end && matchesBoundary(end, last)) && matchesCurrencyPath(
            (eo ? [...next.path].reverse() : next.path).map((e) => e.leg), c)) completed.push(next);
        } else {
          const key = `${destination}:${swaps}`;
          const group = groups.get(key) ?? []; group.push(next); groups.set(key, group);
        }
      }
      completed = compact(completed, true);
      if (expanded > AMOUNT_ROUTE_POLICY.expansions) break;
      frontier = [...groups.values()].flatMap((states) => compact(states));
    }
    const states = compact(completed, true);
    const routeOf = (s:State) => (eo ? [...s.path].reverse() : s.path).map((e) => e.leg);
    const ranked = states.map(routeOf);
    const routes: typeof ranked = [], seen = new Set<string>();
    const add = (route: typeof ranked[number] | undefined) => {
      if (!route) return;
      const id = JSON.stringify(route);
      if (seen.has(id)) return;
      if (routes.length === routeBudget) { pruned = true; return; }
      seen.add(id); routes.push(route);
    };
    add(ranked[0]);
    const unknownEnds = states.filter((s, i, all) => unmodelledEnd(s) && all.findIndex((v) => unmodelledEnd(v) && endIdentity(v) === endIdentity(s)) === i);
    for (const s of unknownEnds.slice(0, AMOUNT_ROUTE_POLICY.unknownPerCurrency))add(routeOf(s));
    for (const s of unknownEnds) add(routeOf(s));
    for (const s of unknownEnds) {
      const variants = states.filter((v) => endIdentity(v) === endIdentity(s));
      variants.sort((a, b) => a.swaps - b.swaps || compare(a, b));add(routeOf(variants[0]));
    }
    const endpoint = (route:typeof ranked[number]) => {
      const swaps = route.filter((l) => !same(l.adapter, ZERO_ADDRESS)), leg = eo ? swaps[0] : swaps[swaps.length - 1];
      return leg ? `${leg.adapter.toLowerCase()}:${leg.data}` : '';
    };
    const represented = () => new Set(routes.map(endpoint));
    let baselines = 0;
    for (const route of baselineRoutes) if (!represented().has(endpoint(route)) && baselines < AMOUNT_ROUTE_POLICY.baselineRoutes) { add(route);baselines++; }
    for (const route of ranked) if (!represented().has(endpoint(route)))add(route);
    for (const route of ranked) add(route);
    for (const route of baselineRoutes) add(route);
    return { routes, pruned: pruned || !!candidates.sourcePruned };
  };
}
