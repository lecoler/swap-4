import type { Address } from 'viem';
import { createRouteEdges } from '../../../../src/ecosystems/evm/domains/swap-aggregator/route-enumeration';
import { estimatePoolAmount } from '../../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/amount-route-selection';
import type { Candidates, FeeConfig, QuoteLeg, RouteQuote, RouteSearchRequest } from '../../../../src/ecosystems/evm/domains/swap-aggregator/types';

const zero = '0x0000000000000000000000000000000000000000';
export const legKey = (leg: QuoteLeg) => JSON.stringify([leg.tokenIn, leg.tokenOut, leg.adapter, leg.data, leg.context, leg.protocol]).toLowerCase();
const routeIdentity = (route: readonly QuoteLeg[]) => route.map(legKey).join('/');
export const sequenceKey = (route: readonly QuoteLeg[]) => [route[0].tokenIn, ...route.map((l) => l.tokenOut)].join(':').toLowerCase();
export const executionKey = (route: readonly QuoteLeg[]) => JSON.stringify(route.map((l) => [l.tokenIn, l.tokenOut, l.adapter, l.data])).toLowerCase();
export const quoteExecutionKey = (quote: RouteQuote) => JSON.stringify(quote.plan.segments.flatMap(({ segment }) =>
  segment.params.hopData.map((data, i) => [segment.params.tokens[i], segment.params.tokens[i + 1], segment.adapter, data]))).toLowerCase();

/** Build a directional trie, preserving exactly the supplied complete route set. */
export function layeredGroups(routes: QuoteLeg[][], eo: boolean) {
  const legs: QuoteLeg[] = [], ids = new Map<string, number>();
  type Group = { currencies: Address[]; nodes: { leg: number; next: number[] }[]; roots: number[] };
  const grouped = new Map<string, Group>();
  for (const route of routes) {
    const key = sequenceKey(route), group = grouped.get(key) ?? { currencies: [route[0].tokenIn, ...route.map((l) => l.tokenOut)], nodes: [], roots: [] };
    let options = group.roots;
    for (const leg of eo ? [...route].reverse() : route) {
      const identity = legKey(leg);
      let id = ids.get(identity);
      if (id === undefined) { id = legs.length;ids.set(identity, id);legs.push(leg); }
      let index = options.find((n) => group.nodes[n].leg === id);
      if (index === undefined) { index = group.nodes.length;options.push(index);group.nodes.push({ leg: id, next: [] }); }
      options = group.nodes[index].next;
    }
    grouped.set(key, group);
  }
  return { legs, groups: [...grouped.values()] };
}

/** Local experiment only. Unknown estimates keep every downstream option; no baseline quote is an input. */
export function formulaShortlist(routes: QuoteLeg[][], request: RouteSearchRequest, candidates: Candidates,
  eo: boolean, keep: number, fees: FeeConfig, v2Fees: Readonly<Record<string, number>>) {
  const started = performance.now();
  const edges = new Map(createRouteEdges(request).map((e) => [legKey(e.leg), e]));
  const groups = new Map<string, QuoteLeg[][]>();
  for (const route of routes) { const key = sequenceKey(route);const rows = groups.get(key) ?? [];rows.push(route);groups.set(key, rows); }
  const isFeeToken = (a: Address) => fees.tokens.some((t) => t.toLowerCase() === (a.toLowerCase() === zero ? candidates.wrappedNative : a).toLowerCase());
  const net = (x: bigint) => x - x * fees.bps / 10_000n;
  const gross = (x: bigint) => x === 0n ? 0n : (x - 1n) * 10_000n / (10_000n - fees.bps) + 1n;
  const selectedKeys = new Set<string>(), decisions: any[] = [];
  const poolIds = (rs: QuoteLeg[][]) => [...new Set(rs.flatMap((r) => r.filter((l) => l.adapter.toLowerCase() !== zero)
    .map((l) => edges.get(legKey(l))!.id.toLowerCase())))].sort();
  for (const [sequence, paths] of groups) {
    const example = paths[0];
    let feeEdge = -1;
    if (fees.bps !== 0n && !(isFeeToken(example[0].tokenIn) && isFeeToken(example.at(-1)!.tokenOut))) {
      if (isFeeToken(example[0].tokenIn)) feeEdge = 0;
      else { const i = example.findIndex((l) => isFeeToken(l.tokenOut));if (i >= 0) feeEdge = i + 1; }
    }
    // Walk the existing route trie. Every retained prefix carries its own estimate;
    // an unmodelled leg invalidates the amount model, not the route.
    const visit = (rows: QuoteLeg[][], step: number, amount: bigint | undefined) => {
      if (step === example.length) { for (const r of rows) selectedKeys.add(routeIdentity(r));return; }
      const index = eo ? example.length - 1 - step : step;
      const paid = amount !== undefined && eo && feeEdge === index + 1 ? gross(amount) : amount;
      const options = new Map<string, QuoteLeg[][]>();
      for (const r of rows) { const key = legKey(r[index]);const list = options.get(key) ?? [];list.push(r);options.set(key, list); }
      const estimates = [...options].map(([key, paths]) => {
        const leg = paths[0][index], edge = edges.get(key);
        if (!edge) throw Error('FORMULA_EDGE_NOT_FOUND');
        const pool = edge.poolIndex === undefined ? undefined : candidates.pools[edge.poolIndex];
        let value = paid === undefined ? undefined : leg.adapter.toLowerCase() === zero ? paid
          : pool && leg.context === '0x' ? estimatePoolAmount(pool, candidates.snapshots?.[edge.poolIndex!], leg.tokenIn, paid, eo,
            v2Fees[pool.source.toLowerCase()]) : undefined;
        if (value === 0n) value = undefined;
        return { key, paths, value };
      });
      const modelled = estimates.filter((e) => e.value !== undefined).sort((a, b) => a.value === b.value ? a.key.localeCompare(b.key)
        : (eo ? a.value! < b.value! : a.value! > b.value!) ? -1 : 1);
      const cutoff = modelled[keep - 1]?.value;
      // Equal rounded estimates remain tied. This avoids arbitrary dropping by address order.
      const retained = estimates.filter((e) => e.value === undefined || cutoff === undefined || (eo ? e.value <= cutoff : e.value >= cutoff));
      decisions.push({ sequence, step, index, amount: paid, options: estimates.length, unknown: estimates.length - modelled.length,
        retained: retained.length, dropped: estimates.filter((e) => !retained.includes(e)).map((e) => ({ leg: e.paths[0][index], estimate: e.value })) });
      for (const e of retained) visit(e.paths, step + 1, e.value !== undefined && !eo && feeEdge === index + 1 ? net(e.value) : e.value);
    };
    visit(paths, 0, !eo && feeEdge === 0 ? net(request.amount) : request.amount);
  }
  const filtered = routes.filter((r) => selectedKeys.has(routeIdentity(r)));
  return { routes: filtered, ms: performance.now() - started, keep, poolIdsBefore: poolIds(routes), poolIdsAfter: poolIds(filtered), decisions };
}
