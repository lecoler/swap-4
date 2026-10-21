import { decodeAbiParameters, parseAbiParameters, type Hex } from 'viem';
import { stableHash, bindCandidatePools } from './client';
import { getAggregatorProfile } from './config/profiles';
import { ROUTE_POLICY_REVISION, matchesCommonRoutePrefix } from './route-policy';
import { createRouteEdges, matchesBoundary } from './route-enumeration';
import { INFINITY_HOP } from './pool-address';
import { METRIC_HOP } from './metric';
import type { CandidateStreamRequest } from './layered-types';
import type { AggregatorDeployment, ExecutionPlan, QuoteLeg } from './types';

export const HISTORY_ROUTE_MS = 7 * 24 * 60 * 60 * 1000;
const ZERO = '0x0000000000000000000000000000000000000000';
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const V4_HOP = parseAbiParameters('((address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks) key,bytes hookData)');
/** No amount, account, recipient, transfer observations or execution verdict. */
export type HistoryLeg = Omit<QuoteLeg, 'context'>;
export interface HistoryRoute { legs: HistoryLeg[]; observedAt: number; expiresAt: number }
export interface HistoryWrite { key: string; route: HistoryRoute }
export interface HistoryStore {
  historical(key: string): Promise<(HistoryRoute | undefined)[]>;
  saveHistorical(rows: readonly HistoryWrite[]): Promise<void>;
}
export function historyScope(deployment: AggregatorDeployment) {
  return stableHash(['history-v1', ROUTE_POLICY_REVISION, deployment, getAggregatorProfile(deployment.chainId)]);
}
export const historyPairKey = (scope: string, a: string, b: string) => `candidate:history:${scope}:${a.toLowerCase()}:${b.toLowerCase()}`;

function protocol(adapter: string, deployment: AggregatorDeployment): number {
  const c = deployment.contracts, metadata = deployment.adapterMetadata?.[adapter.toLowerCase()];
  if (same(adapter, ZERO)) return 0;
  if (deployment.metric && same(adapter, deployment.metric.adapter)) return 3;
  if (metadata) return metadata.protocolType - 2;
  if (c.InfinityCLAdapter && same(adapter, c.InfinityCLAdapter)) return 4;
  if (c.InfinityBinAdapter && same(adapter, c.InfinityBinAdapter)) return 5;
  if (c.UniswapV4Adapter && same(adapter, c.UniswapV4Adapter)) return 2;
  for (const [name, value] of Object.entries(c)) if (value && same(adapter, value)) {
    if (name.endsWith('V2Adapter')) return 0;
    if (name.endsWith('V3Adapter') || name.includes('Algebra')) return 1;
    if (name.endsWith('Adapter')) return 3;
  }
  if (deployment.routerMarkets?.some((m) => same(m.adapter, adapter))) return 3;
  throw Error('HISTORY_ADAPTER_UNSUPPORTED');
}
export function historyLegs(plan: ExecutionPlan, deployment: AggregatorDeployment): HistoryLeg[] {
  const profile = getAggregatorProfile(deployment.chainId);
  return plan.segments.flatMap(({ segment: s }) => s.params.hopData.map((data, i) => {
    const kind = protocol(s.adapter, deployment);
    if (deployment.metric && same(s.adapter, deployment.metric.adapter) && decodeAbiParameters(METRIC_HOP, data)[0].extensionData !== '0x') throw Error('HISTORY_PRIVATE_HOOK_DATA');
    if ([2, 4, 5].includes(kind)) {
      const [{ key, hookData }] = kind === 2 ? decodeAbiParameters(V4_HOP, data) : decodeAbiParameters(INFINITY_HOP, data);
      if (hookData !== (profile.hookData[key.hooks.toLowerCase()] ?? '0x')) throw Error('HISTORY_PRIVATE_HOOK_DATA');
    }
    return { adapter: s.adapter, protocol: kind, tokenIn: s.params.tokens[i], tokenOut: s.params.tokens[i + 1], data };
  }));
}
export const historyRouteId = (legs: readonly HistoryLeg[]): Hex => stableHash(legs.map((l) =>
  [l.adapter.toLowerCase(), l.protocol, l.tokenIn.toLowerCase(), l.tokenOut.toLowerCase(), l.data.toLowerCase()]));
/** All forward contiguous intervals, including every single leg. */
export function historyWrites(scope: string, legs: HistoryLeg[], observedAt: number): HistoryWrite[] {
  const rows: HistoryWrite[] = [];
  for (let start = 0; start < legs.length; start++) for (let end = start + 1; end <= legs.length; end++) {
    const path = legs.slice(start, end);
    if (same(path[0].tokenIn, path[path.length - 1].tokenOut)) continue;
    const direct = start === 0 && end === legs.length;
    rows.push({ key: `${historyPairKey(scope, path[0].tokenIn, path[path.length - 1].tokenOut)}:${direct ? 'direct' : 'derived'}`,
      route: { legs: path, observedAt, expiresAt: observedAt + HISTORY_ROUTE_MS } });
  }
  return rows;
}

/** Validate public identities against this request, without an RPC or prior account state. */
export function validateHistoryRoute(route: HistoryRoute, input: CandidateStreamRequest, deployment: AggregatorDeployment) {
  if (!route || !Number.isSafeInteger(route.observedAt) || !Number.isSafeInteger(route.expiresAt)
    || route.observedAt <= 0 || route.expiresAt <= Date.now()
    || route.expiresAt !== route.observedAt + HISTORY_ROUTE_MS || !Array.isArray(route.legs) || !route.legs.length || route.legs.length > 8) throw Error('HISTORY_ROUTE_INVALID');
  const profile = getAggregatorProfile(input.chainId), legs = route.legs;
  let token = input.tokenIn;
  const address = (s: unknown) => typeof s === 'string' && /^0x[\da-f]{40}$/i.test(s);
  for (const l of legs) {
    if (!address(l.adapter) || !address(l.tokenIn) || !address(l.tokenOut) || typeof l.data !== 'string'
      || !/^0x(?:[\da-f]{2})*$/i.test(l.data) || l.data.length > 16386 || !same(l.tokenIn, token)
      || l.protocol !== protocol(l.adapter, deployment)) throw Error('HISTORY_ROUTE_INVALID');
    if (same(l.adapter, ZERO) && !(l.data === '0x' && (same(l.tokenIn, ZERO) && same(l.tokenOut, profile.wrappedNative)
      || same(l.tokenOut, ZERO) && same(l.tokenIn, profile.wrappedNative)))) throw Error('HISTORY_WRAP_INVALID');
    if (deployment.metric && same(l.adapter, deployment.metric.adapter)) {
      const [hop] = decodeAbiParameters(METRIC_HOP, l.data);
      if (hop.pool === ZERO || hop.extensionData !== '0x') throw Error('HISTORY_PRIVATE_HOOK_DATA');
    }
    if ([2, 4, 5].includes(l.protocol)) {
      const [{ key, hookData }] = l.protocol === 2 ? decodeAbiParameters(V4_HOP, l.data) : decodeAbiParameters(INFINITY_HOP, l.data);
      if (hookData !== (profile.hookData[key.hooks.toLowerCase()] ?? '0x')) throw Error('HISTORY_PRIVATE_HOOK_DATA');
    }
    for (const c of input.children) if ([l.tokenIn, l.tokenOut].some((t) => same(t, c.token))) {
      if (l.protocol !== 0 || !same(deployment.sourceAdapters?.[c.factory.toLowerCase()] ?? ZERO, l.adapter)
        || !c.parents.some((p) => same(p, same(l.tokenIn, c.token) ? l.tokenOut : l.tokenIn))) throw Error('HISTORY_CHILD_MISMATCH');
    }
    token = l.tokenOut;
  }
  const swaps = legs.filter((l) => !same(l.adapter, ZERO));
  const internal = (l:HistoryLeg) => l.protocol === 3 && (!deployment.metric || !same(l.adapter, deployment.metric.adapter));
  if (!same(token, input.tokenOut) || swaps.length > input.maxHops) throw Error('HISTORY_ROUTE_INVALID');
  for (const [boundary, actual] of [[input.first, swaps[0]], [input.last, swaps[swaps.length - 1]]] as const) {
    if (!boundary.enabled) { if (actual && internal(actual)) throw Error('HISTORY_BOUNDARY_MISMATCH'); continue; }
    const expected = boundary.internalMarket ? boundary : createRouteEdges({ candidates: {
      tokenIn: input.tokenIn, tokenOut: input.tokenOut, wrappedNative: profile.wrappedNative, maxHops: BigInt(input.maxHops),
      first: input.first, last: input.last, pools: [boundary.pool] }, bindings: bindCandidatePools([boundary.pool], deployment, { context: input.context }),
      amount: 1n, context: input.context, largestPoolIds: [], depthFiltered: false }).find((e) => matchesBoundary(e, boundary))?.leg;
    if (!actual || !expected || !same(actual.adapter, expected.adapter) || !same(actual.data, expected.data)
      || !same(actual.tokenIn, expected.tokenIn) || !same(actual.tokenOut, expected.tokenOut)) throw Error('HISTORY_BOUNDARY_MISMATCH');
  }
  if (swaps.slice(1, -1).some(internal)) throw Error('HISTORY_BOUNDARY_MISMATCH');
  const tokens = [input.tokenIn, ...legs.map((l) => l.tokenOut)], normalized = tokens.map((t) => same(t, ZERO) ? profile.wrappedNative.toLowerCase() : t.toLowerCase()).filter((t, i, a) => !i || t !== a[i - 1]);
  if (new Set(normalized).size !== normalized.length || !matchesCommonRoutePrefix(tokens, { ...input, wrappedNative: profile.wrappedNative, commonTokens: profile.intermediates })) throw Error('HISTORY_ROUTE_POLICY');
}
