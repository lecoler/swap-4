import { toHex, type Address, type Hex } from 'viem';
import type { PoolCatalog } from './pool-catalog';
import { ZERO_ADDRESS } from '../../config/chain-addresses';
import { EMPTY_BOUNDARY } from './candidate-request';
import { candidatePoolKey, computeV2PoolAddress, computeV3PoolAddress, orderedTokens, isManagerPool } from './pool-address';
import type { Boundary, Candidates, DiscoveryRequest, InfinitySource, InfinityTemplate, Pool, PoolSnapshot } from './types';

export type DepthBatch = readonly [readonly bigint[], readonly number[], (readonly PoolSnapshot[])?];
export type DepthBatchReader = (protocol: Pool['protocol'], source: Address, ids: readonly Hex[]) => Promise<DepthBatch>;
export interface DepthReadJob { protocol: Pool['protocol']; source: Address; ids: readonly Hex[] }
export type CombinedDepthReader = (jobs: readonly DepthReadJob[]) => Promise<readonly DepthBatch[]>;
export interface PoolRead { pool: Pool; depth: bigint; state: number; snapshot?: PoolSnapshot; readAt?: number }
export const validDepthBatch = (result: DepthBatch, count: number) => result[0].length === count && result[1].length === count
  && result[1].every((s) => Number.isInteger(s) && s >= 0 && s <= 3)
  && (!result[2] || result[2].length === count && result[2].every((s, i) => s.depth === result[0][i] && s.state === result[1][i]));
export type V4TemplatesForPair = (source: DiscoveryRequest['v4Sources'][number], currency0: Address, currency1: Address)
  => DiscoveryRequest['v4Sources'][number]['templates'];
export type InfinityTemplatesForPair = (source: InfinitySource, currency0: Address, currency1: Address) => readonly InfinityTemplate[];
export const CANDIDATE_BATCH_POLICY = { addressBatchSize: 512, v4BatchSize: 1024 } as const;
export const COMPACT_DEPTH_POLICY = { currencies: 6, addresses: 128, v4: 1024, groups: 8, gas: 30_000_000n } as const;
export interface DiscoveryOptions {
  poolCatalog?: PoolCatalog | false;
  /** The reader returns all work through gas-aware continuation internally. */
  dynamicPages?: boolean;
  first?: Boundary;
  last?: Boundary;
  current?: () => boolean;
  addressBatchSize?: number;
  v4BatchSize?: number;
  initCodeHashes?: Readonly<Record<string, Hex>>;
  readTogether?: CombinedDepthReader;
  /** When supplied, use these exact V4 pools instead of enumerating any V4 templates. */
  knownV4Pools?: readonly Pool[];
  /** Verified exact V2/V3 identities; independent of the template probe scope. */
  knownAddressPools?: readonly Pool[];
  /** Resolve only reached frontier currencies; the mode owns its directory/cache. */
  resolveV4Pools?: (frontier: readonly Address[], pairs: readonly (readonly [Address, Address])[]) => Promise<readonly Pool[]>;
  /** Add generic/pair-scoped templates alongside exact directory pools. */
  v4TemplatesForPair?: V4TemplatesForPair;
  infinityTemplatesForPair?: InfinityTemplatesForPair;
  /** Optional V2/V3 probe scope; known exact pools and explicit fixed legs remain independent. */
  v2V3Currencies?: readonly Address[];
  /** Optional pair restriction inside the V2/V3 currency scope. */
  v2V3PairAllowed?: (currency0: Address, currency1: Address) => boolean;
  /** Mode-owned pair scope; evaluated after directory resolution and before hashing. */
  pairAllowed?: (currency0: Address, currency1: Address) => boolean;
  /** Enumerate the same scope without constructing a full frontier cross product. */
  pairCurrencies?: (currency: Address) => readonly Address[];
  /** Caller-owned session cache; the caller must evict stale mutable pool state. */
  poolReads?: Map<string, PoolRead>;
}
const lower = (a: Address) => a.toLowerCase() as Address;
const ZERO: Address = ZERO_ADDRESS;
const failureData = toHex('Pool depth read failed');
const pairKey = (a: Address, b: Address) => orderedTokens(a, b).join(':');

/** Shared address planning; computing an address never proves a pool exists. */
export function configuredAddressPools(request: DiscoveryRequest, a: Address, b: Address, hashes: Readonly<Record<string, Hex>>): Pool[] {
  const [currency0, currency1] = orderedTokens(a, b);
  if (currency0 === ZERO) return [];
  const key = { currency0, currency1, fee: 0, tickSpacing: 0, hooks: ZERO };
  return [
    ...request.v2Sources.map((s, i): Pool => {
      const hash = hashes[lower(s.factory)];if (!hash) throw new Error('AGGREGATOR_POOL_INIT_HASH_REQUIRED');
      return { protocol: 0, source: s.factory, reader: ZERO, pool: computeV2PoolAddress(s.factory, a, b, hash), key, sourceIndex: BigInt(i) };
    }),
    ...request.v3Sources.flatMap((s, i) => {
      const hash = hashes[lower(s.factory)];if (!hash) throw new Error('AGGREGATOR_POOL_INIT_HASH_REQUIRED');
      return [...new Set(s.feeTiers)].map((fee): Pool => ({ protocol: 1, source: s.factory, reader: ZERO,
        pool: computeV3PoolAddress(s.factory, a, b, fee, hash, s.poolDeployer, s.poolType), key: { ...key, fee }, sourceIndex: BigInt(i) }));
    }),
  ];
}

/** Infinity parameters include hook permissions and spacing; never reuse a Uniswap V4 key. */
export function configuredInfinityPools(request: DiscoveryRequest, a: Address, b: Address, templatesForPair?: InfinityTemplatesForPair): Pool[] {
  const [currency0, currency1] = orderedTokens(a, b);
  if (currency0 === currency1) return [];
  return (request.infinitySources ?? []).flatMap((source, i) =>
    (templatesForPair?.(source, currency0, currency1) ?? source.templates ?? []).map((template): Pool => ({
      protocol: source.protocol, source: source.manager, reader: source.manager, pool: ZERO, sourceIndex: BigInt(i),
      infinityKey: { currency0, currency1, poolManager: source.manager, ...template },
      key: { currency0, currency1, hooks: template.hooks, fee: template.fee, tickSpacing: Number(BigInt(template.parameters) >> 16n & 0xffffffn) },
    })));
}

/** Layered discovery within the mode's pair scope; only bounded depth reads run on chain. */
export async function discoverCandidatePools(request: DiscoveryRequest, read: DepthBatchReader, options: DiscoveryOptions = {}): Promise<Candidates> {
  const active = () => { if (options.current && !options.current()) throw new DOMException('Superseded candidate discovery', 'AbortError'); };
  active();
  const maxHops = Number(request.maxHops);
  if (!Number.isSafeInteger(maxHops) || maxHops <= 0) throw new Error('AGGREGATOR_INVALID_HOPS');
  const first = options.first?.enabled ? options.first : EMPTY_BOUNDARY;
  const last = options.last?.enabled ? options.last : EMPTY_BOUNDARY;
  const weth = lower(request.wrappedNative), input = lower(request.tokenIn), output = lower(request.tokenOut);
  const compatible = (a: Address, b: Address) => lower(a) === lower(b)
    || weth !== ZERO && [lower(a), lower(b)].every((x) => x === ZERO || x === weth);
  for (const [b, isFirst] of [[first, true], [last, false]] as const) if (b.enabled) {
    if (lower(b.tokenIn) === lower(b.tokenOut) || !compatible(isFirst ? input : b.tokenOut, isFirst ? b.tokenIn : output)
      || (b.internalMarket ? b.adapter === ZERO || b.data === '0x'
        : pairKey(b.tokenIn, b.tokenOut) !== pairKey(b.pool.key.currency0, b.pool.key.currency1))) throw new Error('AGGREGATOR_INVALID_BOUNDARY');
  }
  const coins = [...new Set([input, output, ...request.intermediates.map(lower), ...(weth !== ZERO ? [ZERO, weth] : []),
    ...[first, last].filter((b) => b.enabled).flatMap((b) => [lower(b.tokenIn), lower(b.tokenOut)])])];
  const coinOrder = new Map(coins.map((coin, index) => [coin, index]));
  const pairTargets = new Map<Address, Address[]>();
  const targets = (a: Address) => {
    // A resolver can discover new cross-pairs in this very layer. It must see
    // the original frontier; pairAllowed runs after it updates the evidence.
    if (!options.pairCurrencies || options.resolveV4Pools) return coins;
    let values = pairTargets.get(a);
    if (!values) {
      values = [...new Set(options.pairCurrencies(a).map(lower))].filter((b) => coinOrder.has(b))
        .sort((x, y) => coinOrder.get(x)! - coinOrder.get(y)!);
      pairTargets.set(a, values);
    }
    return values;
  };
  const fixed = [first, last].filter((b) => b.enabled && !b.internalMarket).map((b) => b.pool);
  const v4ByPair = new Map<string, Map<string, Pool>>();
  const addV4 = (pools: readonly Pool[]) => {
    for (const pool of pools) {
      if (!isManagerPool(pool.protocol)) throw new Error('AGGREGATOR_INVALID_V4_POOL');
      const pair = pairKey(pool.key.currency0, pool.key.currency1), list = v4ByPair.get(pair) ?? new Map<string, Pool>();
      list.set(candidatePoolKey(pool), pool); v4ByPair.set(pair, list);
    }
  };
  addV4(options.knownV4Pools ?? []);
  const addressByPair = new Map<string, Pool[]>();
  const addressByTemplate = new Map<string, Pool>();
  for (const pool of options.knownAddressPools ?? []) {
    if (pool.protocol !== 0 && pool.protocol !== 1) throw new Error('AGGREGATOR_INVALID_ADDRESS_POOL');
    const id = pairKey(pool.key.currency0, pool.key.currency1), list = addressByPair.get(id) ?? [];
    list.push(pool);addressByPair.set(id, list);
    addressByTemplate.set(`${pool.protocol}:${lower(pool.source)}:${id}:${pool.key.fee}`, pool);
  }
  // Request-local only: reuse computed hashes without persisting mutable depth.
  const identifiers = new WeakMap<Pool, string>();
  const identity = (pool: Pool) => { let id = identifiers.get(pool); if (!id) { id = candidatePoolKey(pool); identifiers.set(pool, id); } return id; };
  const fixedIds = new Set(fixed.map(identity));
  const queriedIds = new Set<string>();
  const rows = new Map<string, { pool: Pool; depth: bigint; state: number; snapshot?: PoolSnapshot }>();
  const failures: Candidates['failures'][number][] = [];
  const connectedPairs = new Set<string>(), probedPairs = new Set<string>();
  let liquidityFiltered = false;
  const hashes: Readonly<Record<string, Hex>> = options.initCodeHashes ?? {};
  const v2V3Currencies = options.v2V3Currencies && new Set(options.v2V3Currencies.map(lower));
  const limit = { addresses: options.addressBatchSize ?? CANDIDATE_BATCH_POLICY.addressBatchSize,
    v4: options.v4BatchSize ?? CANDIDATE_BATCH_POLICY.v4BatchSize };
  if (Object.values(limit).some((n) => !Number.isSafeInteger(n) || n < 1)) throw new Error('AGGREGATOR_INVALID_BATCH');
  const noteFailure = (pool: Pool, reason = failureData) => failures.push({ source: pool.source, token0: pool.key.currency0,
    token1: pool.key.currency1, parameters: '0x' as Hex, reason });
  const accept = (pool: Pool, depth: bigint, state: number, snapshot?: PoolSnapshot, readAt?: number) => {
    if (pool.protocol === 1 && request.v3Sources[Number(pool.sourceIndex)]?.poolType === 'algebra-v1' && snapshot) {
      pool = { ...pool, key: { ...pool.key, fee: snapshot.lpFee } };
    }
    options.poolReads?.set(identity(pool), { pool, depth, state, snapshot, readAt });
    queriedIds.add(identity(pool));
    if (state === 3) noteFailure(pool);
    if (state === 0) return;
    if (state === 2 && !fixedIds.has(identity(pool))) {
      liquidityFiltered = true; return;
    }
    const id = identity(pool);
    if (!rows.has(id)) rows.set(id, { pool, depth, state, snapshot });
    connectedPairs.add(pairKey(pool.key.currency0, pool.key.currency1));
  };
  // A rejected call is not converted to an empty batch. Its bounded work can be
  // retried by the existing quote lifecycle; already-running stale reads are ignored.
  function jobsFor(pools: Pool[]) {
    const unique = new Map<string, Pool>();
    for (const pool of pools) if (!queriedIds.has(identity(pool)) && !unique.has(identity(pool))) unique.set(identity(pool), pool);
    const groups = new Map<string, Pool[]>();
    for (const pool of unique.values()) {
      const group = `${pool.protocol}:${pool.source.toLowerCase()}`;
      const list = groups.get(group) ?? []; list.push(pool); groups.set(group, list);
    }
    const jobs: Pool[][] = [];
    for (const list of groups.values()) {
      const size = options.dynamicPages ? list.length : isManagerPool(list[0].protocol) ? limit.v4 : limit.addresses;
      for (let i = 0; i < list.length; i += size) jobs.push(list.slice(i, i + size));
    }
    return jobs;
  }
  const readJob = (job: Pool[]): DepthReadJob => ({ protocol: job[0].protocol, source: job[0].source,
    ids: job.map((p) => isManagerPool(p.protocol) ? identity(p).split(':')[1] as Hex : p.pool) });
  async function readPools(pools: Pool[], together = false) {
    for (const pool of pools) if (!queriedIds.has(identity(pool))) {
      const cached = options.poolReads?.get(identity(pool));
      if (cached) accept(pool, cached.depth, cached.state, cached.snapshot, cached.readAt);
    }
    const jobs = jobsFor(pools);
    if (!jobs.length) return;
    let results: readonly DepthBatch[] = new Array(jobs.length);
    const started = Date.now();
    if ((together || options.dynamicPages) && options.readTogether) {
      active(); results = await options.readTogether(jobs.map(readJob)); active();
      if (results.length !== jobs.length || results.some((result, i) => !validDepthBatch(result, jobs[i].length))) throw new Error('AGGREGATOR_INVALID_DEPTH_RESULT');
    } else {
      const collected: DepthBatch[] = [];
      for (const job of jobs) {
        active();
        const spec = readJob(job);
        const result = await read(spec.protocol, spec.source, spec.ids);
        active();
        if (!validDepthBatch(result, job.length)) throw new Error('AGGREGATOR_INVALID_DEPTH_RESULT');
        collected.push(result);
      }
      results = collected;
    }
    active();
    jobs.forEach((job, i) => job.forEach((pool, j) => accept(pool, results[i][0][j], results[i][1][j], results[i][2]?.[j], started)));
  }
  function generate(a: Address, b: Address): Pool[] {
    const [currency0, currency1] = orderedTokens(a, b), pools: Pool[] = [];
    const key: Pool['key'] = { currency0, currency1, fee: 0, tickSpacing: 0, hooks: ZERO };
    if (currency0 !== ZERO && (!v2V3Currencies || v2V3Currencies.has(currency0) && v2V3Currencies.has(currency1))
      && (!options.v2V3PairAllowed || options.v2V3PairAllowed(currency0, currency1))) {
      const saved = options.poolCatalog ? options.poolCatalog.pair(a, b)?.filter((p) => !isManagerPool(p.protocol)) : undefined;
      pools.push(...(saved ?? configuredAddressPools(request, a, b, hashes)).map((p) =>
        addressByTemplate.get(`${p.protocol}:${lower(p.source)}:${pairKey(a, b)}:${p.key.fee}`) ?? p));
    }
    const known = [...addressByPair.get(pairKey(a, b)) ?? [], ...v4ByPair.get(pairKey(a, b))?.values() ?? []];
    pools.push(...configuredInfinityPools(request, a, b, options.infinityTemplatesForPair));
    const result = () => [...(options.poolCatalog ? options.poolCatalog.filter(pools) : pools), ...known];
    if ((options.knownV4Pools !== undefined || options.resolveV4Pools) && !options.v4TemplatesForPair) return result();
    request.v4Sources.forEach((s, i) => {
      for (const t of options.v4TemplatesForPair?.(s, currency0, currency1) ?? s.templates) {
        const pool: Pool = { protocol: 2, source: s.manager, reader: s.stateView, pool: ZERO, key: { ...key, ...t }, sourceIndex: BigInt(i) };
        if (!Number.isInteger(t.tickSpacing) || t.tickSpacing <= 0 || t.tickSpacing > 32767 || !Number.isInteger(t.fee) || t.fee < 0
          || (t.fee > 1_000_000 && t.fee !== 0x800000)) { noteFailure(pool, toHex('Invalid V4 template')); continue; }
        pools.push(pool);
      }
    });
    return result();
  }
  async function probe(pairs: [Address, Address][]) {
    if (options.resolveV4Pools) {
      const frontier = [...new Set(pairs.filter(([a, b]) => !probedPairs.has(pairKey(a, b))).map(([a]) => a))];
      if (frontier.length) { addV4(await options.resolveV4Pools(frontier, pairs)); active(); }
    }
    const pools: Pool[] = []; let generated = 0;
    for (const [a, b] of pairs) {
      const id = pairKey(a, b); if (probedPairs.has(id)) continue;
      if (options.pairAllowed && !options.pairAllowed(a, b)) continue;
      probedPairs.add(id); pools.push(...generate(a, b));
      // Avoid one long CPU task while hashing a large layer on the browser thread.
      if (++generated % 16 === 0) { await new Promise((resolve) => setTimeout(resolve, 0)); active(); }
    }
    await readPools(pools);
  }
  const sameFixed = first.enabled && last.enabled && !first.internalMarket && !last.internalMarket
    && identity(first.pool) === identity(last.pool) && lower(first.tokenIn) === lower(last.tokenIn) && lower(first.tokenOut) === lower(last.tokenOut);
  const consumed = Number(first.enabled) + Number(last.enabled);
  const start = lower(first.enabled ? first.tokenOut : input), goal = lower(last.enabled ? last.tokenIn : output);
  const blocked = new Set<Address>();
  if (first.enabled) { blocked.add(lower(first.tokenIn)); blocked.add(input); }
  if (last.enabled) { blocked.add(lower(last.tokenOut)); blocked.add(output); }
  const invalidBoundary = blocked.has(start) || blocked.has(goal) || first.enabled && last.enabled && lower(first.tokenIn) === lower(last.tokenOut);
  const remaining = Math.min(maxHops - consumed, coins.length - 1);
  // Small graphs and preselected sparse graphs can fit one bounded read even
  // with more currencies. The actual pool/group budget below stays unchanged;
  // unscoped large graphs and oversized jobs keep layered discovery.
  if (options.readTogether && (coins.length <= COMPACT_DEPTH_POLICY.currencies || options.pairCurrencies && !options.resolveV4Pools) && input !== output) {
    const pairs: [Address, Address][] = [];
    const distanceFloor = (a: Address, b: Address) => compatible(a, b) ? 0 : 1;
    if (!sameFixed && !invalidBoundary && start !== goal && remaining > 0) {
      for (const a of coins) for (const b of targets(a)) {
        if (coinOrder.get(a)! >= coinOrder.get(b)!) continue;
        if (!blocked.has(a) && !blocked.has(b) && Math.min(distanceFloor(start, a) + 1 + distanceFloor(b, goal),
          distanceFloor(start, b) + 1 + distanceFloor(a, goal)) <= remaining) pairs.push([a, b]);
      }
    }
    if (options.resolveV4Pools && pairs.length) {
      addV4(await options.resolveV4Pools([...new Set(pairs.flat())], pairs)); active();
    }
    const failureStart = failures.length;
    const allowedPairs = options.pairAllowed ? pairs.filter(([a, b]) => options.pairAllowed!(a, b)) : pairs;
    const prefetched = [...fixed, ...allowedPairs.flatMap(([a, b]) => generate(a, b))];
    const jobs = jobsFor(prefetched);
    const addresses = jobs.filter((job) => !isManagerPool(job[0].protocol)).reduce((n, job) => n + job.length, 0);
    const v4 = jobs.filter((job) => isManagerPool(job[0].protocol)).reduce((n, job) => n + job.length, 0);
    if (options.dynamicPages || addresses <= COMPACT_DEPTH_POLICY.addresses && v4 <= COMPACT_DEPTH_POLICY.v4 && jobs.length <= COMPACT_DEPTH_POLICY.groups) {
      await readPools(prefetched, true);
      allowedPairs.forEach(([a, b]) => probedPairs.add(pairKey(a, b)));
    } else failures.splice(failureStart); // The layered fallback records invalid templates only for pairs it probes.
  }
  await readPools(fixed);
  let fixedValid = fixed.every((p) => rows.has(identity(p)) && rows.get(identity(p))!.state !== 3);
  if (invalidBoundary) fixedValid = sameFixed;
  const reach = (dist: Map<Address, number>, coin: Address, level: number) => {
    if ((dist.get(coin) ?? Infinity) > level) dist.set(coin, level);
    if (weth !== ZERO && (coin === ZERO || coin === weth)) {
      const other = coin === ZERO ? weth : ZERO;
      if (!blocked.has(other) && (dist.get(other) ?? Infinity) > level) dist.set(other, level);
    }
  };
  if (fixedValid && input !== output && !sameFixed && remaining >= 0 && start !== goal) {
    const left = new Map<Address, number>(), right = new Map<Address, number>();
    reach(left, start, 1); reach(right, goal, 1);
    for (let level = 1; level <= Math.floor(remaining / 2); level++) {
      const layer = [left, right].map((dist) => [...dist].filter(([, d]) => d === level).map(([a]) => a));
      const pairs: [Address, Address][] = layer.flatMap((frontier) => frontier.flatMap((a) => targets(a).filter((b) => a !== b && !blocked.has(b)).map((b) => [a, b] as [Address, Address])));
      await probe(pairs);
      [left, right].forEach((dist, side) => {
 for (const a of layer[side]) for (const b of coins)
        if (a !== b && !blocked.has(b) && connectedPairs.has(pairKey(a, b))) reach(dist, b, level + 1);
});
    }
    if (remaining % 2) await probe([...left.keys()].flatMap((a) => targets(a).filter((b) => right.has(b) && a !== b && !blocked.has(b)).map((b) => [a, b] as [Address, Address])));
  }
  // Graph work occurs only after merging all batches in a layer. A route may use
  // pools from different batches, protocols and sources.
  const included = new Set<string>(); let hasRoute = false;
  const adjacency = new Map(coins.map((a) => [a, [] as { to: Address; cost: number; id?: string }[]]));
  const connect = (a: Address, b: Address, cost: number, id?: string) => {
    if (coinOrder.has(b) && !blocked.has(b)) adjacency.get(a)?.push({ to: b, cost, ...(id ? { id } : {}) });
  };
  for (const id of connectedPairs) {
    const [a, b] = id.split(':') as [Address, Address];
    connect(a, b, 1, id); connect(b, a, 1, id);
  }
  if (weth !== ZERO) { connect(ZERO, weth, 0); connect(weth, ZERO, 0); }
  for (const edges of adjacency.values()) edges.sort((a, b) => coinOrder.get(a.to)! - coinOrder.get(b.to)!);
  // Minimum remaining swap count is a safe lower bound, including free wraps.
  const distance = new Map<Address, number>([[goal, 0]]);
  for (let round = 0; round < coins.length; round++) {
    let changed = false;
    for (const [a, edges] of adjacency) for (const e of edges) {
      const next = (distance.get(e.to) ?? Infinity) + e.cost;
      if (next < (distance.get(a) ?? Infinity)) { distance.set(a, next); changed = true; }
    }
    if (!changed) break;
  }
  const walk = (here: Address, hops: number, seen: Set<Address>, path: string[]) => {
    if (here === goal) { hasRoute = true; path.forEach((edge) => included.add(edge)); return; }
    if ((distance.get(here) ?? Infinity) > hops) return;
    for (const edge of adjacency.get(here) ?? []) if (!seen.has(edge.to) && edge.cost <= hops) {
      seen.add(edge.to); walk(edge.to, hops - edge.cost, seen, edge.id ? [...path, edge.id] : path); seen.delete(edge.to);
    }
  };
  if (fixedValid && input !== output) {
    if (sameFixed) hasRoute = true;
    else if (remaining >= 0) walk(start, remaining, new Set([...blocked, start]), []);
  }
  const kept = hasRoute ? [...rows.values()].filter((r) => fixedIds.has(identity(r.pool)) || included.has(pairKey(r.pool.key.currency0, r.pool.key.currency1))) : [];
  active();
  return { pools: kept.map((r) => r.pool), depths: kept.map((r) => r.depth), depthStates: kept.map((r) => r.state), liquidityFiltered,
    ...(kept.length && kept.every((r) => r.snapshot) ? { snapshots: kept.map((r) => r.snapshot!) } : {}),
    tokenIn: request.tokenIn, tokenOut: request.tokenOut, currencies: coins, maxHops: request.maxHops, wrappedNative: request.wrappedNative,
    first, last, hasRoute, discoveryComplete: failures.length === 0, failures };
}
