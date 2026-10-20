import type { Address, Hex } from 'viem';
import type { Pool, PoolSnapshot, QuoteLeg } from './types';
import { legIdentity, type CandidateStreamEvent } from './layered-types';

/** Negotiated transport only. Existing deployed pages still receive version 1. */
export const CANDIDATE_COMPACT_MEDIA = 'application/vnd.muskswap.candidates.v2+ndjson';
const ZERO: Address = '0x0000000000000000000000000000000000000000';
type CompactPool = Omit<Pool, 'sourceIndex' | 'reader' | 'pool' | 'key'> & {
  sourceIndex?: string; reader?: Address; pool?: Address;
  key: Pick<Pool['key'], 'currency0' | 'currency1' | 'fee'> & Partial<Pick<Pool['key'], 'tickSpacing' | 'hooks'>>;
};
type CompactState = {
  pool: number; observedAt: number; state: number; depth: string;
  reserve0?: string; reserve1?: string; sqrtPriceX96?: string;
  tick?: number; lpFee?: number; protocolFee?: number;
};
type CompactGroup = {
  id: string; revision: string; currencies: readonly Address[]; legs: number[];
  nodes: { leg: number; next: number[] }[]; roots: number[];
};
export type CompactCandidateEvent = {
  version: 2; requestId: string; sequence: number;
} & ({ type: 'candidates'; groups: CompactGroup[]; legs: QuoteLeg[]; pools: CompactPool[]; states?: CompactState[] }
  | { type: 'end'; complete: boolean });

function compactPool(p: Pool): CompactPool {
  return {
    protocol: p.protocol, source: p.source,
    ...(p.reader !== ZERO ? { reader: p.reader } : {}),
    ...(p.pool !== ZERO ? { pool: p.pool } : {}),
    ...(p.sourceIndex ? { sourceIndex: p.sourceIndex.toString() } : {}),
    key: { currency0: p.key.currency0, currency1: p.key.currency1, fee: p.key.fee,
      ...(p.key.tickSpacing ? { tickSpacing: p.key.tickSpacing } : {}),
      ...(p.key.hooks !== ZERO ? { hooks: p.key.hooks } : {}) },
    ...(p.infinityKey ? { infinityKey: p.infinityKey } : {}),
  };
}
function compactState(pool: number, observedAt: number, s: PoolSnapshot): CompactState {
  return { pool, observedAt, state: s.state, depth: s.depth.toString(),
    ...(s.reserve0 ? { reserve0: s.reserve0.toString() } : {}),
    ...(s.reserve1 ? { reserve1: s.reserve1.toString() } : {}),
    ...(s.sqrtPriceX96 ? { sqrtPriceX96: s.sqrtPriceX96.toString() } : {}),
    ...(s.tick ? { tick: s.tick } : {}), ...(s.lpFee ? { lpFee: s.lpFee } : {}),
    ...(s.protocolFee ? { protocolFee: s.protocolFee } : {}) };
}
/** Dictionaries and state deltas live for exactly one response, never across users. */
export function candidateWireEncoder() {
  const legs = new Map<string, number>(), pools = new Map<string, number>(), states = new Map<number, string>();
  return (event: CandidateStreamEvent): CompactCandidateEvent => {
    const envelope = { version: 2 as const, requestId: event.requestId, sequence: event.sequence };
    if (event.type === 'end') return { ...envelope, type: 'end', complete: event.complete };
    const addedLegs: QuoteLeg[] = [], addedPools: CompactPool[] = [];
    const groups = event.groups.map(({ id, revision, legs: local, group }) => {
      const mapping = local.map((leg) => {
        const key = legIdentity(leg);let index = legs.get(key);
        if (index === undefined) { index = legs.size;legs.set(key, index);addedLegs.push(leg); } return index;
      });
      return { id, revision, currencies: group.currencies, legs: mapping, roots: group.roots.map(Number),
        nodes: group.nodes.map((n) => ({ leg: Number(n.leg), next: n.next.map(Number) })) };
    });
    const indices = event.pools.map((pool) => {
      const p = compactPool(pool), key = JSON.stringify(p);let index = pools.get(key);
      if (index === undefined) { index = pools.size;pools.set(key, index);addedPools.push(p); } return index;
    });
    const changed = event.poolStates?.flatMap(({ snapshot, observedAt }, i) => {
      const state = compactState(indices[i], observedAt, snapshot), key = JSON.stringify(state);
      if (states.get(state.pool) === key) return [];
      states.set(state.pool, key);return [state];
    });
    return { ...envelope, type: 'candidates', groups, legs: addedLegs, pools: addedPools,
      ...(changed ? { states: changed } : {}) };
  };
}

const shape = (): never => { throw Error('CANDIDATE_STREAM_SHAPE'); };
const integer = (n: number, min = 0, max = Number.MAX_SAFE_INTEGER) =>
  Number.isSafeInteger(n) && n >= min && n <= max ? n : shape();
const uint = (s: string): bigint => {
  if (typeof s !== 'string' || !/^(0|[1-9]\d{0,77})$/.test(s)) return shape();
  const n = BigInt(s);return n < 1n << 256n ? n : shape();
};
const address = (s: Address): Address => typeof s === 'string' && /^0x[\da-f]{40}$/i.test(s) ? s : shape();
const hex = (s: Hex): Hex => typeof s === 'string' && /^0x(?:[\da-f]{2})*$/i.test(s) && s.length <= 32770 ? s : shape();
const list = <T>(items: readonly T[]): readonly T[] => Array.isArray(items) && items.length <= 32768 ? items : shape();
const at = <T>(items: readonly T[], index: number): T => items[integer(index, 0, items.length - 1)];
function expandPool(p: CompactPool): Pool {
  if (![0, 1, 2, 4, 5].includes(p.protocol)) return shape();
  const pool: Pool = { protocol: p.protocol, source: address(p.source), reader: address(p.reader ?? ZERO),
    pool: address(p.pool ?? ZERO), sourceIndex: uint(p.sourceIndex ?? '0'),
    key: { currency0: address(p.key.currency0), currency1: address(p.key.currency1),
      fee: integer(p.key.fee, 0, 0xffffff), tickSpacing: integer(p.key.tickSpacing ?? 0, -8388608, 8388607),
      hooks: address(p.key.hooks ?? ZERO) } };
  if (p.infinityKey) {
    const k = p.infinityKey;
    if (!/^0x[\da-f]{64}$/i.test(k.parameters)) return shape();
    pool.infinityKey = { currency0: address(k.currency0), currency1: address(k.currency1),
      hooks: address(k.hooks), poolManager: address(k.poolManager), fee: integer(k.fee, 0, 0xffffff), parameters: k.parameters };
  }
  if ((p.protocol === 4 || p.protocol === 5) && !pool.infinityKey) return shape();
  return pool;
}
/** Restore the existing domain contract; no quote/UI consumer needs wire details. */
export function candidateWireDecoder() {
  const legs: QuoteLeg[] = [], pools: Pool[] = [];
  return (event: CompactCandidateEvent): CandidateStreamEvent => {
    const envelope = { version: 1 as const, requestId: event.requestId, sequence: event.sequence };
    if (event.type === 'end') {
      if (typeof event.complete !== 'boolean') return shape();
      return { ...envelope, type: 'end', complete: event.complete };
    }
    const added = list(event.pools).map(expandPool);
    pools.push(...added);
    legs.push(...list(event.legs).map((l) => ({ tokenIn: address(l.tokenIn), tokenOut: address(l.tokenOut),
      adapter: address(l.adapter), protocol: integer(l.protocol, 0, 5), data: hex(l.data), context: hex(l.context) })));
    if (legs.length > 32768 || pools.length > 32768) return shape();
    const groups = list(event.groups).map((g) => {
      if (typeof g.id !== 'string' || g.id.length > 256 || typeof g.revision !== 'string' || g.revision.length > 256) return shape();
      const local = list(g.legs).map((n) => at(legs, n));
      const nodes = list(g.nodes).map((node, i) => {
        return { leg: BigInt(integer(node.leg, 0, local.length - 1)),
          next: list(node.next).map((n) => BigInt(integer(n, i + 1, g.nodes.length - 1))) };
      });
      return { id: g.id, revision: g.revision, legs: local, group: {
        currencies: list(g.currencies).map(address), nodes,
        roots: list(g.roots).map((n) => BigInt(integer(n, 0, nodes.length - 1))),
      } };
    });
    const updates = event.states === undefined ? undefined : list(event.states).map((s) => ({
      pool: at(pools, s.pool), observedAt: integer(s.observedAt),
      snapshot: { state: integer(s.state, 0, 3), depth: uint(s.depth),
        reserve0: uint(s.reserve0 ?? '0'), reserve1: uint(s.reserve1 ?? '0'), sqrtPriceX96: uint(s.sqrtPriceX96 ?? '0'),
        // Infinity Bin stores its uint24 active bin ID in the shared tick slot.
        tick: integer(s.tick ?? 0, -8388608, at(pools, s.pool).protocol === 5 ? 0xffffff : 8388607), lpFee: integer(s.lpFee ?? 0, 0, 0xffffff),
        protocolFee: integer(s.protocolFee ?? 0, 0, 0xffffff) },
    }));
    // State-bearing packets always include every newly introduced pool's state.
    if (updates && added.some((pool) => !updates.some((u) => u.pool === pool))) return shape();
    return { ...envelope, type: 'candidates', groups,
      pools: updates ? updates.map((u) => u.pool) : added,
      ...(updates ? { poolStates: updates.map(({ snapshot, observedAt }) => ({ snapshot, observedAt })) } : {}) };
  };
}
