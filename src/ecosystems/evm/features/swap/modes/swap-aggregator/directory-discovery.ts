import { toHex, type Address, type Hex } from 'viem';
import { ZERO_ADDRESS } from '../../../../config/chain-addresses';
import type { AggregatorClient } from '../../../../domains/swap-aggregator/client';
import type { InfinityTemplatesForPair, PoolRead, V4TemplatesForPair } from '../../../../domains/swap-aggregator/candidate-discovery';
import { candidatePoolKey, orderedTokens } from '../../../../domains/swap-aggregator/pool-address';
import type { Boundary, Candidates, DiscoveryRequest, Pool } from '../../../../domains/swap-aggregator/types';
import { DIRECTORY_MAX_TOKENS, V4PoolDirectory, type DirectoryPool, type DirectoryReadOptions } from './pool-directory';
import { readDirectoryDepths } from './directory-depths';
import { createCachedPoolReader } from './cached-pools';

export interface DirectoryDiscoveryConfig {
  directory: V4PoolDirectory;
  commonTokens: () => readonly Address[];
  /** Additional directory exclusions; these do not become base intermediates. */
  directoryExcludedTokens?: () => readonly Address[];
  /** Extra bridges for V2/V3 only; these do not expand the V4 template scope. */
  v2V3Intermediates?: () => readonly Address[];
  poolInitCodeHashes?: Readonly<Record<string, Hex>>;
  /** Configured V4 PoolManager -> official PositionManager for missing PoolKey reads. */
  v4PositionManagers?: Readonly<Record<string, Address>>;
  templateRevision: string;
  v4TemplatesForPair: V4TemplatesForPair;
  infinityTemplatesForPair?: InfinityTemplatesForPair;
  boundaries?: (tokenIn: Address, tokenOut: Address) => { first?: Boundary; last?: Boundary };
}
const lower = (value: Address) => value.toLowerCase() as Address;
const unique = (values: readonly Address[]) => [...new Set(values.map(lower))];
const key = (p: DirectoryPool) => `${p.poolManager}:${p.poolId}`;
const pairKey = (a: Address, b: Address) => orderedTokens(a, b).join(':');
type DiscoveryReadOptions = DirectoryReadOptions & { boundaries?: { first?: Boundary;last?: Boundary }; discoveryTokens?: readonly Address[] };
const fundraisingTokens = (boundaries: NonNullable<DiscoveryReadOptions['boundaries']>, discoveryTokens: readonly Address[] = []) => unique([
  ...discoveryTokens,
  ...(boundaries.first?.enabled ? [boundaries.first.tokenOut] : []),
  ...(boundaries.last?.enabled ? [boundaries.last.tokenIn] : []),
]);

/** All currencies use one bounded depth pipeline; the directory only supplements exact V4 identities. */
export function createDirectoryDiscovery(config: DirectoryDiscoveryConfig) {
  const continuations = new WeakMap<Candidates, () => Promise<Candidates>>();
  const readCachedPools = createCachedPoolReader(config.poolInitCodeHashes);
  const excludedTokens = (request: DiscoveryRequest) => new Set(unique([
    ...config.commonTokens(),
    ...(config.directoryExcludedTokens?.() ?? []),
    ...(request.wrappedNative !== ZERO_ADDRESS ? [ZERO_ADDRESS, request.wrappedNative] as const : []),
  ]));
  const run = async (request: DiscoveryRequest, client: AggregatorClient, options: DiscoveryReadOptions,
    expandRelatedTokens: boolean): Promise<Candidates> => {
    const active = () => { if (options.signal?.aborted || options.current?.() === false) throw new DOMException('Discovery superseded', 'AbortError'); };
    active();
    if (client.deployment.chainId !== config.directory.config.chainId) throw new Error('AGGREGATOR_DIRECTORY_CHAIN_MISMATCH');
    const boundaries = options.boundaries ?? config.boundaries?.(request.tokenIn, request.tokenOut) ?? {};
    const input = lower(boundaries.first?.enabled ? boundaries.first.tokenOut : request.tokenIn);
    const output = lower(boundaries.last?.enabled ? boundaries.last.tokenIn : request.tokenOut);
    const blocked = new Set(unique([
      ...(boundaries.first?.enabled ? [request.tokenIn, boundaries.first.tokenIn] : []),
      ...(boundaries.last?.enabled ? [request.tokenOut, boundaries.last.tokenOut] : []),
    ]));
    const wraps: Address[] = request.wrappedNative !== ZERO_ADDRESS ? [ZERO_ADDRESS, request.wrappedNative] : [];
    const common = new Set(unique([...config.commonTokens(), ...wraps]));
    const intermediates = config.v2V3Intermediates?.() ?? [];
    const discoveryTokens = unique(options.discoveryTokens ?? []).filter((token) => !blocked.has(token));
    const fundraising = new Set(fundraisingTokens(boundaries, discoveryTokens));
    const excluded = new Set([...excludedTokens(request), ...fundraising]);
    const restrictedFundraising = new Set([...fundraising].filter((token) => !common.has(token)));
    const fundingPairAllowed = (a: Address, b: Address) =>
      (!restrictedFundraising.has(lower(a)) || common.has(lower(b)))
      && (!restrictedFundraising.has(lower(b)) || common.has(lower(a)));
    const querySeeds = unique([input, output, ...discoveryTokens]);
    const base = unique([request.tokenIn, request.tokenOut, input, output, ...common, ...request.intermediates, ...discoveryTokens,
      ...[boundaries.first, boundaries.last].flatMap((b) => b?.enabled ? [b.tokenIn, b.tokenOut] : [])]);
    const anchors = new Set(unique([...base, ...intermediates]));
    // Read only an existing cache snapshot, before any directory await. Pool
    // metadata can overlap directory HTTP, but must finish before depth RPCs.
    const cachedPoolsPending = readCachedPools(request, client, [...anchors].filter((t) => !blocked.has(t)),
      () => !options.signal?.aborted && options.current?.() !== false);
    let cachedPools: Pool[] = [];
    const cachedPairs = new Set<string>();
    const cachedCurrencies = new Set<Address>();
    const loadCachedPools = async () => {
      cachedPools = (await cachedPoolsPending).filter((p) => !blocked.has(p.key.currency0) && !blocked.has(p.key.currency1));
      active();
      for (const p of cachedPools) {
        cachedPairs.add(pairKey(p.key.currency0, p.key.currency1));
        cachedCurrencies.add(p.key.currency0);cachedCurrencies.add(p.key.currency1);
      }
    };
    // Cached counterparts get common-currency connectors, not a cross product
    // with V4 directory currencies or other optional counterparts.
    const v2V3PairAllowed = (a: Address, b: Address) => fundingPairAllowed(a, b)
      && (anchors.has(lower(a)) && anchors.has(lower(b)) || common.has(lower(a)) || common.has(lower(b)));
    const scopedTemplates = (allowed: ReadonlySet<Address>, anchors = allowed): V4TemplatesForPair => (source, a, b) => {
      if (!allowed.has(lower(a)) || !allowed.has(lower(b)) || blocked.has(lower(a)) || blocked.has(lower(b))
        || !fundingPairAllowed(a, b) || !anchors.has(lower(a)) && !anchors.has(lower(b))) return [];
      const templates = config.v4TemplatesForPair(source, a, b);
      // Fundraising connectors use generic, hookless templates against common
      // currencies. Exact pools from an ordinary endpoint remain independent.
      return restrictedFundraising.has(lower(a)) || restrictedFundraising.has(lower(b))
        ? templates.filter((template) => lower(template.hooks) === ZERO_ADDRESS) : templates;
    };
    if (querySeeds.every((token) => excluded.has(token))) {
      await loadCachedPools();
      const result = await client.discover({ ...request, intermediates: unique([...request.intermediates, ...common, ...discoveryTokens, ...intermediates, ...cachedCurrencies]) },
        { ...boundaries, initCodeHashes: config.poolInitCodeHashes, knownAddressPools: cachedPools, v2V3Currencies: unique([...anchors, ...cachedCurrencies]), v2V3PairAllowed,
          pairAllowed: (a, b) => cachedPairs.has(pairKey(a, b)) || v2V3PairAllowed(a, b),
          v4TemplatesForPair: scopedTemplates(new Set(base)), current: () => { active(); return true; } });
      active(); return result;
    }
    // Only requested tokens have complete directory coverage. A returned pool's
    // other currency must not be mistaken for a token whose directory was read.
    const covered = new Set<Address>();
    const queryTokens = async (values: readonly Address[]) => {
      const tokens = unique(values).filter((token) => !excluded.has(token) && !blocked.has(token));
      if (tokens.length === 0) return [];
      const result = await config.directory.loadTokens(tokens, options);
      active();
      for (const token of tokens) covered.add(token);
      return result;
    };
    const fixedIds = new Set([boundaries.first, boundaries.last].filter((b) => b?.enabled && !b.internalMarket).map((b) => candidatePoolKey(b!.pool)));
    const known = new Map<string, Pool>(), reads = new Map<string, PoolRead>();
    const knownPairs = new Set<string>();
    const neighbours = new Map<Address, Set<Address>>();
    const failures = new Map<string, Candidates['failures'][number]>();
    const merge = async (values: readonly DirectoryPool[], allowed?: ReadonlySet<Address>) => {
      const pools: Pool[] = [];
      for (const p of values) {
        // Fixed endpoint tokens only use their declared market. Fundraising
        // counterpart directories must not add other pools touching that token.
        if ((blocked.has(p.key.currency0) || blocked.has(p.key.currency1)) && !fixedIds.has(key(p))) continue;
        if (allowed && (!allowed.has(p.key.currency0) || !allowed.has(p.key.currency1))) continue;
        const index = request.v4Sources.findIndex((s) => lower(s.manager) === p.poolManager);
        if (index < 0) {
          failures.set(key(p), { source: p.poolManager, token0: p.key.currency0, token1: p.key.currency1, parameters: p.poolId, reason: toHex('Pool manager is not configured') });
          continue;
        }
        const pool: Pool = { protocol: 2, source: p.poolManager, reader: request.v4Sources[index].stateView,
          pool: ZERO_ADDRESS, key: p.key, sourceIndex: BigInt(index) };
        pools.push(pool);
        known.set(key(p), pool);
        knownPairs.add(pairKey(p.key.currency0, p.key.currency1));
        for (const [a, b] of [[p.key.currency0, p.key.currency1], [p.key.currency1, p.key.currency0]]) {
          const next = neighbours.get(a) ?? new Set<Address>(); next.add(b); neighbours.set(a, next);
        }
      }
      await readDirectoryDepths(pools, client, reads, active);
    };
    const initialPools = await queryTokens(querySeeds);
    await loadCachedPools();
    await merge(initialPools);
    const usable = () => [...known.values()].filter((pool) => {
      if (fixedIds.has(candidatePoolKey(pool))) return true;
      const state = reads.get(candidatePoolKey(pool))!.state;
      return state !== 0 && state !== 2;
    });
    // Optional V2/V3-only bridges do not widen V4 templates. The product keeps
    // endpoints, common currencies and actual directory counterparts here.
    const v4Currencies = unique([...base, ...usable().flatMap((p) => [p.key.currency0, p.key.currency1])]);
    const allowed = new Set(v4Currencies);
    const currencies = unique([...v4Currencies, ...intermediates, ...cachedCurrencies]);
    // Keep endpoint/configured bridge probes and observed pairs. Two currencies
    // appearing in the directory separately do not justify their cross product.
    const v2V3Currencies = unique([...anchors, ...cachedCurrencies]);
    for (const p of cachedPools) for (const [a, b] of [[p.key.currency0, p.key.currency1], [p.key.currency1, p.key.currency0]]) {
      const next = neighbours.get(a) ?? new Set<Address>();next.add(b);neighbours.set(a, next);
    }
    const pairAllowed = (a: Address, b: Address) => knownPairs.has(pairKey(a, b)) || cachedPairs.has(pairKey(a, b))
      || fundingPairAllowed(a, b) && (anchors.has(lower(a)) || anchors.has(lower(b)));
    const pairCurrencies = (a: Address) => restrictedFundraising.has(lower(a)) ? [...common, ...(neighbours.get(lower(a)) ?? [])]
      : anchors.has(lower(a)) ? currencies : [...anchors, ...(neighbours.get(lower(a)) ?? [])];
    const v4TemplatesForPair = scopedTemplates(allowed, new Set(base));
    const resolved = new Set(querySeeds);
    const resolveV4Pools = async (frontier: readonly Address[], pairs: readonly (readonly [Address, Address])[]) => {
      // If an excluded currency is the anchor, read the ordinary other side's
      // directory before marking that pair probed; otherwise its edge can be lost.
      const wanted = unique([...frontier, ...pairs.flatMap(([a, b]) => excluded.has(a) ? [b] : excluded.has(b) ? [a] : [])]);
      const missing: Address[] = [];
      for (const token of wanted) {
        if (!allowed.has(token) || blocked.has(token) || excluded.has(token) || resolved.has(token)) continue;
        const cached = config.directory.cached(token);
        if (cached) { await merge(cached, allowed); resolved.add(token); } else missing.push(token);
      }
      const requests: Address[][] = [];
      for (let i = 0; i < missing.length; i += DIRECTORY_MAX_TOKENS) requests.push(missing.slice(i, i + DIRECTORY_MAX_TOKENS));
      for (const tokens of requests) {
        active();
        const result = await queryTokens(tokens);
        await merge(result, allowed); for (const token of tokens) resolved.add(token);
      }
      return [...known.values()];
    };
    const phase = async (expand: boolean): Promise<Candidates> => {
      active();
      // Bound each on-chain read, not the currency set. The shared discovery
      // pipeline reads all necessary batches sequentially.
      const candidates = await client.discover({ ...request, intermediates: currencies.filter((c) => c !== lower(request.tokenIn) && c !== lower(request.tokenOut)) }, { ...boundaries,
        initCodeHashes: config.poolInitCodeHashes, knownAddressPools: cachedPools,
        knownV4Pools: [...known.values()].filter((p) => allowed.has(p.key.currency0) && allowed.has(p.key.currency1)), poolReads: reads,
        ...(expand ? { resolveV4Pools } : {}), pairAllowed, pairCurrencies, v2V3Currencies, v2V3PairAllowed,
        // A complete directory already supplies these pairs' exact PoolKeys.
        // Restore template probes only in the single no-quote fallback.
        v4TemplatesForPair: expand ? v4TemplatesForPair : (source, a, b) =>
          covered.has(lower(a)) || covered.has(lower(b)) ? [] : v4TemplatesForPair(source, a, b),
        current: () => { active(); return true; } });
      active();
      const relevantFailures = [...failures.values()].filter((f) => allowed.has(f.token0) && allowed.has(f.token1));
      const result = { ...candidates, discoveryComplete: candidates.discoveryComplete && relevantFailures.length === 0,
        failures: [...candidates.failures, ...relevantFailures] };
      if (!expand && ((request.v4Sources.length > 0 && covered.size > 0)
        || v4Currencies.some((c) => !blocked.has(c) && !excluded.has(c) && !resolved.has(c)))) {
        continuations.set(result, () => phase(true));
      }
      return result;
    };
    return phase(expandRelatedTokens);
  };
  const discover = (request: DiscoveryRequest, client: AggregatorClient, options: DiscoveryReadOptions = {}) =>
    run(request, client, options, false);
  return Object.assign(discover, {
    // Invoked by quote orchestration only after a completed search has no quote.
    async expand(request: DiscoveryRequest, client: AggregatorClient, candidates: Candidates, options: DiscoveryReadOptions = {}) {
      if (options.signal?.aborted || options.current?.() === false) throw new DOMException('Discovery superseded', 'AbortError');
      const resume = continuations.get(candidates);
      if (resume) { continuations.delete(candidates); return resume(); }
      const boundaries = options.boundaries ?? config.boundaries?.(request.tokenIn, request.tokenOut) ?? {};
      const excluded = new Set([...excludedTokens(request), ...fundraisingTokens(boundaries, options.discoveryTokens)]);
      const blocked = new Set(unique([
        ...(boundaries.first?.enabled ? [request.tokenIn, boundaries.first.tokenIn] : []),
        ...(boundaries.last?.enabled ? [request.tokenOut, boundaries.last.tokenOut] : []),
      ]));
      const endpoints = new Set(unique([
        boundaries.first?.enabled ? boundaries.first.tokenOut : request.tokenIn,
        boundaries.last?.enabled ? boundaries.last.tokenIn : request.tokenOut,
        ...(options.discoveryTokens ?? []),
      ]).filter((token) => !blocked.has(token)));
      if ([...endpoints].every((token) => excluded.has(token))) return undefined;
      return run(request, client, options, true);
    },
  });
}
