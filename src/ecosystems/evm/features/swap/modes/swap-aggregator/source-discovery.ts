import type { Address } from 'viem';
import { ZERO_ADDRESS } from '../../../../config/chain-addresses';
import { getCachedTokenMetadata } from '../../../../domains/tokens/token-metadata-cache';
import { getQuoteCacheSoftTtlMs, SWAP_REFRESH_POLICY } from '../../../../config/quote-lifetime';
import type { AggregatorClient } from '../../../../domains/swap-aggregator/client';
import { configuredAddressPools, configuredInfinityPools, type PoolRead } from '../../../../domains/swap-aggregator/candidate-discovery';
import type { Boundary, Candidates, DiscoveryRequest, Pool } from '../../../../domains/swap-aggregator/types';
import type { DirectoryDiscoveryConfig } from './directory-discovery';
import { createPoolIdentityReader, resolvePoolIdentity, type PoolHint } from './pool-identity';
import { createV4PoolIdentityReader } from './v4-pool-identity';
import { createInfinityIdentityReader, infinityCandidate } from './infinity-pool-identity';
import { createIdentitySnapshotReader } from './identity-snapshots';
import { mergePools, pair, unique, poolId, usd } from './pool-sources/identity';
import { candidatePoolKey, computeV4PoolId, computeInfinityPoolId, orderedTokens, isManagerPool, isInfinity } from '../../../../domains/swap-aggregator/pool-address';
import { pricePoolScope, rememberPricePools, rememberPriceSourceMetadata } from '../../../../domains/swap-aggregator/price-pools';
import { selectSourceGraph, selectSourcePools } from './pool-sources/selection';
import type { PoolSourceEvent, PoolSourceRequest, SourcePool, SourceProfile } from './pool-sources/types';
import { checkAborted } from './pool-sources/compat';
import { localPairScope, mergedPairConnections } from '../../../../domains/swap-aggregator/local-pair-scope';
import { poolIdentityCache, poolIdentityScope } from '../../../../domains/swap-aggregator/pool-identity-cache';
import { loadPoolCatalog } from '../../../../domains/swap-aggregator/pool-catalog';
import { getAggregatorProfile } from '../../../../domains/swap-aggregator/config/profiles';

export interface SourceDiscoveryOptions { tokenDecimals?: Record<string, number>; current: () => boolean; signal?: AbortSignal; boundaries?: { first?: Boundary; last?: Boundary }; discoveryTokens?: readonly Address[]; discoveryPools?: readonly Pool[];
  /** Resolve advertised endpoint manager pools before all HTTP sources settle. */
  resolveEndpointIdentities?: boolean;
}
export function makeSourceRequest(request: DiscoveryRequest, chainId: number, options: SourceDiscoveryOptions): PoolSourceRequest {
  const first = options.boundaries?.first, last = options.boundaries?.last;
  const tokenDecimals: Record<string, number> = {};
  for (const token of unique([first?.enabled ? first.tokenOut : request.tokenIn, last?.enabled ? last.tokenIn : request.tokenOut])) {
    const decimals = options.tokenDecimals?.[token] ?? getCachedTokenMetadata(chainId, token)?.decimals;
    if (decimals !== undefined) tokenDecimals[token] = decimals;
  }
  return { chainId, tokenDecimals, tokenIn: request.tokenIn.toLowerCase() as Address, tokenOut: request.tokenOut.toLowerCase() as Address,
    marketContext: { input: (first?.enabled ? first.tokenOut : request.tokenIn).toLowerCase() as Address,
      output: (last?.enabled ? last.tokenIn : request.tokenOut).toLowerCase() as Address,
      fixedHops: Number(!!first?.enabled) + Number(!!last?.enabled),
      blocked: unique([...(first?.enabled ? [first.tokenIn] : []), ...(last?.enabled ? [last.tokenOut] : [])]),
      fundraising: unique([...(options.discoveryTokens ?? []), ...(first?.enabled ? [first.tokenOut] : []), ...(last?.enabled ? [last.tokenIn] : [])]) } };
}
/** Local and HTTP stages share a serialized, short-lived state cache for each chain/configuration. */
export function createSourceDiscovery(policy: Omit<DirectoryDiscoveryConfig, 'directory'>) {
  // A bounded transaction graph can omit a parent's native-price bridge. Read
  // that one connection with the existing address-pool batch, not a second RPC.
  const priceBridgePairs = (request: PoolSourceRequest, profile: SourceProfile, pools: readonly Pool[]) => {
    if (profile.wrappedNative === ZERO_ADDRESS) return new Set<string>();
    const normal = (a: Address) => (a.toLowerCase() === ZERO_ADDRESS ? profile.wrappedNative : a).toLowerCase() as Address;
    const endpoints = new Set([request.marketContext?.input ?? request.tokenIn, request.marketContext?.output ?? request.tokenOut].map(normal));
    const common = new Set([...profile.common, profile.wrappedNative].map(normal));
    const blocked = new Set((request.marketContext?.blocked ?? []).map(normal));
    const pairs = new Set<string>();
    for (const p of pools) {
      const a = normal(p.key.currency0), b = normal(p.key.currency1);
      for (const [endpoint, parent] of [[a, b], [b, a]]) if (endpoints.has(endpoint) && !common.has(endpoint)
        && !common.has(parent) && !blocked.has(parent)) pairs.add(pair(parent, normal(profile.wrappedNative)));
    }
    return pairs;
  };
  // Nonexistent template identities belong to discovery, not amount pricing.
  // Live/empty-liquidity pools and failed reads retain the short state lifetime.
  const freshRead = (read: PoolRead | undefined, now: number, ttl: number, advertised = false) => read?.readAt !== undefined
    && !(read.state === 0 && advertised)
    && now >= read.readAt && now - read.readAt < (read.state === 0 && !advertised ? SWAP_REFRESH_POLICY.routeRediscoveryMs : ttl);
  const identities = createPoolIdentityReader(policy.poolInitCodeHashes);
  const v4Identities = createV4PoolIdentityReader(policy.v4PositionManagers);
  const infinityIdentities = createInfinityIdentityReader();
  const sessions = new Map<string, { reads: Map<string, PoolRead>; queue: Promise<unknown> }>();
  const sessionFor = (request: DiscoveryRequest, client: AggregatorClient) => {
    const key = JSON.stringify([client.deployment, poolIdentityScope(client.deployment.chainId, request, policy.poolInitCodeHashes ?? {})]);
    let session = sessions.get(key);if (!session) { session = { reads: new Map(), queue: Promise.resolve() };sessions.set(key, session); }
    while (sessions.size > 24) sessions.delete(sessions.keys().next().value!);
    return session;
  };
  // Full prepares identities and their state together; mutable snapshots retain
  // the same age/cancellation rules when consumed by serialized discovery.
  const prepare = async (request: DiscoveryRequest, client: AggregatorClient, options: SourceDiscoveryOptions, profile: SourceProfile,
    sourceRequest: PoolSourceRequest, event?: PoolSourceEvent) => {
    const active = () => { checkAborted(options.signal);if (!options.current()) throw new DOMException('Discovery superseded', 'AbortError'); };
    active();
    const current = () => !options.signal?.aborted && options.current();
    const catalog = await loadPoolCatalog(getAggregatorProfile(client.deployment.chainId), request);active();
    const reads = new Map<string, PoolRead>();
    const seeds: SourcePool[] = (options.discoveryPools ?? []).filter((p) =>
      p.protocol === 0 ? request.v2Sources.some((s) => s.factory.toLowerCase() === p.source.toLowerCase())
        : p.protocol === 1 ? request.v3Sources.some((s) => s.factory.toLowerCase() === p.source.toLowerCase())
          : p.protocol === 2 ? request.v4Sources.some((s) => s.manager.toLowerCase() === p.source.toLowerCase())
            : isInfinity(p.protocol) && !!p.infinityKey && request.infinitySources?.some((s) => s.protocol === p.protocol && s.manager.toLowerCase() === p.source.toLowerCase())).map((p) => ({
      id: isInfinity(p.protocol) ? computeInfinityPoolId(p.infinityKey!) : p.protocol === 2 ? computeV4PoolId(p.key) : p.pool.toLowerCase() as Address,
      protocol: p.protocol as 0 | 1 | 2 | 4 | 5, manager: isManagerPool(p.protocol) ? p.source.toLowerCase() as Address : undefined,
      infinityKey: p.infinityKey ? { ...p.infinityKey, currency0: p.infinityKey.currency0.toLowerCase() as Address,
        currency1: p.infinityKey.currency1.toLowerCase() as Address, poolManager: p.infinityKey.poolManager.toLowerCase() as Address,
        hooks: p.infinityKey.hooks.toLowerCase() as Address } : undefined,
      key: p.protocol === 2 ? { ...p.key, currency0: p.key.currency0.toLowerCase() as Address,
        currency1: p.key.currency1.toLowerCase() as Address, hooks: p.key.hooks.toLowerCase() as Address } : undefined, fee: p.key.fee,
      token0: p.key.currency0.toLowerCase() as Address, token1: p.key.currency1.toLowerCase() as Address,
      queriedTokens: unique([request.tokenIn, request.tokenOut].filter((t) => [p.key.currency0.toLowerCase(), p.key.currency1.toLowerCase()].includes(t.toLowerCase()))),
      observations: [], sources: [],
    }));
    const protectedIds = new Set(seeds.map(poolId));
    const seedById = new Map(seeds.map((p) => [poolId(p), p]));
    const compatible = (p: SourcePool) => {
      const seed = seedById.get(poolId(p));return !seed ||
        (p.protocol === undefined || p.protocol === seed.protocol) && (!p.token0 || p.token0 === seed.token0) && (!p.token1 || p.token1 === seed.token1);
    };
    // Conflicting HTTP hints cannot erase a pool identity already read by the classifier.
    let metadata = mergePools([event?.pools.filter(compatible) ?? [], event?.unresolved.filter(compatible) ?? [], seeds]);
    const targets = unique([sourceRequest.marketContext?.input ?? request.tokenIn, sourceRequest.marketContext?.output ?? request.tokenOut,
      ...metadata.flatMap((p) => p.queriedTokens)]);
    // Pair-scoped APIs tag bridge pools with both queried endpoints. That tag
    // does not make a known bridge pool an endpoint pool: rank known currencies
    // by actual membership, reserving query tags for incomplete identities.
    const hintFor = (p: SourcePool, protocol: 0 | 1): PoolHint => ({ protocol, address: p.id as Address,
      token0: p.token0, token1: p.token1, fee: p.fee,
      tokens: new Set(p.token0 && p.token1 ? [p.token0, p.token1] : p.queriedTokens) });
    // Verify complete immutable identities before metadata budgets are applied.
    // Otherwise a high-TVL address that fails CREATE2 can evict a real pool,
    // and rejecting it later cannot restore the identity omitted from hints.
    const exactById = new Map(metadata.flatMap((p) => {
      if (p.protocol !== 0 && p.protocol !== 1) return [];
      const pool = resolvePoolIdentity(request, hintFor(p, p.protocol), policy.poolInitCodeHashes ?? {});
      return pool ? [[poolId(p), pool] as const] : [];
    }));
    // mergePools already verifies complete manager-pool key hashes and currencies.
    const verifiedIds = new Set(metadata.filter((p) => exactById.has(poolId(p))
      || p.protocol === 2 && !!p.key && request.v4Sources.some((s) => s.manager.toLowerCase() === p.manager)
      || isInfinity(p.protocol ?? -1) && !!infinityCandidate(p, request)).map(poolId));
    // Keep advertised V4 routes through identity resolution, before dropping incomplete keys.
    // Light uses cached keys only; full batches missing keys for the bounded source graph.
    const v4Graph = selectSourceGraph(sourceRequest, profile, metadata.filter((p) => isManagerPool(p.protocol ?? -1)), protectedIds, event?.pairs, verifiedIds);
    // Exact CREATE2 identities in the bounded graph need no identity RPC. Keep
    // intermediate pools too, including advertised fees outside local templates.
    const exact = selectSourceGraph(sourceRequest, profile, metadata, protectedIds, event?.pairs, verifiedIds).pools.filter((p) => exactById.has(poolId(p)));
    const chosen = mergePools([exact, ...targets.map((token) => selectSourcePools(metadata.filter((p) => p.id.length === 42 &&
      (p.token0 && p.token1 ? p.token0 === token || p.token1 === token : p.queriedTokens.includes(token))), 8, protectedIds, verifiedIds))]);
    const hints: PoolHint[] = chosen.flatMap((p) => (p.protocol === 0 || p.protocol === 1 ? [p.protocol] as const : p.protocol === undefined ? [0, 1] as const : []).map((protocol) =>
      hintFor(p, protocol)));
    const combined = client.deployment.identitySnapshots ? createIdentitySnapshotReader(client, current, reads, () => {
      // Read the advertised graph's known pools/probes with its missing identities.
      // Final graph selection still runs after recovery; newly revealed pairs are
      // discovered normally, never discarded to force a single RPC.
      const graph = selectSourceGraph(sourceRequest, profile, metadata, protectedIds, event?.pairs, verifiedIds);
      const normal = (a: Address) => (a.toLowerCase() === ZERO_ADDRESS ? profile.wrappedNative : a).toLowerCase() as Address;
      const currencies = unique([...(event?.pairs?.length ? graph.paths.flat() : []), ...graph.pools.flatMap((p) => [p.token0!, p.token1!]), ZERO_ADDRESS, request.wrappedNative]);
      const pools: Pool[] = hints.flatMap((hint) => {
        const pool = resolvePoolIdentity(request, hint, policy.poolInitCodeHashes ?? {});return pool ? [pool] : [];
      });
      const pairs = new Set<string>();
      for (const p of graph.pools) if (p.protocol === 2 && p.manager) {
        const i = request.v4Sources.findIndex((s) => s.manager.toLowerCase() === p.manager);
        if (i < 0) continue;
        pairs.add(`${p.manager}:${pair(p.token0!, p.token1!)}`);
        if (p.key) pools.push({ protocol: 2, source: p.manager, reader: request.v4Sources[i].stateView, sourceIndex: BigInt(i), pool: ZERO_ADDRESS, key: p.key });
      }
      for (const p of graph.pools) if (isInfinity(p.protocol ?? -1)) {
        const pool = infinityCandidate(p, request);if (pool) pools.push(pool);
      }
      const pricePairs = priceBridgePairs(sourceRequest, profile, pools);
      for (const [i, a] of currencies.entries()) for (const b of currencies.slice(i + 1)) {
        const graphPair = graph.allowed.has(pair(normal(a), normal(b)));
        if (!graphPair && !pricePairs.has(pair(normal(a), normal(b)))) continue;
        const begin = pools.length;
        pools.push(...(catalog?.pair(a, b)?.filter((p) => !isManagerPool(p.protocol)) ?? configuredAddressPools(request, a, b, policy.poolInitCodeHashes ?? {})));
        if (!graphPair) continue;
        pools.push(...configuredInfinityPools(request, a, b, policy.infinityTemplatesForPair));
        const [currency0, currency1] = orderedTokens(a, b);
        request.v4Sources.forEach((source, sourceIndex) => {
          if (pairs.has(`${source.manager.toLowerCase()}:${pair(a, b)}`)) return;
          for (const template of policy.v4TemplatesForPair(source, a, b)) pools.push({ protocol: 2, source: source.manager,
            reader: source.stateView, sourceIndex: BigInt(sourceIndex), pool: ZERO_ADDRESS, key: { currency0, currency1, ...template } });
        });
        if (catalog) pools.splice(begin, pools.length - begin, ...catalog.filter(pools.slice(begin)));
      }
      const cached = sessionFor(request, client).reads, now = Date.now(), ttl = getQuoteCacheSoftTtlMs(client.deployment.chainId);
      const advertised = new Set(metadata.map((p) => poolId(p).toLowerCase()));
      return pools.filter((pool) => {
        const id = isInfinity(pool.protocol) ? computeInfinityPoolId(pool.infinityKey!) : pool.protocol === 2 ? computeV4PoolId(pool.key) : pool.pool;
        return !freshRead(cached.get(candidatePoolKey(pool)), now, ttl, advertised.has(`${isManagerPool(pool.protocol) ? pool.source : ''}:${id}`.toLowerCase()));
      });
    }) : undefined;
    // A usable ordinary quote does not prove an advertised custom-Hook pool is
    // worse. Resolve endpoint identities as they arrive; keep bridge-only
    // identity work in full and retain the existing graph/identity budgets.
    const endpoints = new Set([sourceRequest.marketContext?.input ?? request.tokenIn,
      sourceRequest.marketContext?.output ?? request.tokenOut].map((t) => t.toLowerCase()));
    const earlyPools = options.resolveEndpointIdentities ? v4Graph.pools.filter((p) =>
      endpoints.has(p.token0!) || endpoints.has(p.token1!)) : [];
    const managerHints = event?.type === 'full' ? v4Graph.pools : earlyPools;
    const [recovered, verified, infinity] = await Promise.all([
      v4Identities(request, client, managerHints.length ? managerHints : v4Graph.pools, current, event?.type === 'full' || !!earlyPools.length, combined),
      identities(request, client, hints, current, event?.type !== 'light', combined),
      infinityIdentities(request, client, managerHints.length ? managerHints : v4Graph.pools, current, event?.type === 'full' || !!earlyPools.length, reads, combined),
    ]);active();
    metadata = mergePools([metadata, recovered, infinity]);
    const byAddress = new Map(verified.map((p) => [p.pool, p]));
    metadata = metadata.flatMap((p) => {
      if (isInfinity(p.protocol ?? -1)) return infinityCandidate(p, request) ? [p] : [];
      if (p.protocol === 2) return p.key && p.manager && request.v4Sources.some((s) => s.manager.toLowerCase() === p.manager) ? [p] : [];
      const v = byAddress.get(p.id as Address);return v ? [{ ...p, protocol: v.protocol as 0 | 1, token0: v.key.currency0, token1: v.key.currency1,
        fee: v.protocol === 0 ? p.fee : v.key.fee }] : [];
    });
    const graph = selectSourceGraph(sourceRequest, profile, metadata, protectedIds, event?.pairs);
    const known: Pool[] = graph.pools.map((p) => {
      if (isInfinity(p.protocol ?? -1)) return infinityCandidate(p, request)!;
      if (p.protocol !== 2) return byAddress.get(p.id as Address)!;
      const i = request.v4Sources.findIndex((s) => s.manager.toLowerCase() === p.manager);
      return { protocol: 2, source: p.manager!, reader: request.v4Sources[i].stateView, sourceIndex: BigInt(i), pool: ZERO_ADDRESS, key: p.key! };
    });
    return { graph, known, chosen, reads };
  };
  const discover = (request: DiscoveryRequest, client: AggregatorClient, options: SourceDiscoveryOptions, profile: SourceProfile,
    sourceRequest: PoolSourceRequest, event?: PoolSourceEvent, prepared?: ReturnType<typeof prepare>): Promise<Candidates> => {
    const hashes = policy.poolInitCodeHashes ?? {};
    const s = sessionFor(request, client);
    const run = async () => {
      const active = () => { checkAborted(options.signal);if (!options.current()) throw new DOMException('Discovery superseded', 'AbortError'); };
      active();
      const { graph, known, chosen, reads } = await (prepared ?? prepare(request, client, options, profile, sourceRequest, event));active();
      const normal = (a: Address) => (a.toLowerCase() === ZERO_ADDRESS ? profile.wrappedNative : a).toLowerCase() as Address;
      const local = request.v2Sources.length || request.v3Sources.length ? localPairScope(
        sourceRequest.marketContext?.input ?? request.tokenIn, sourceRequest.marketContext?.output ?? request.tokenOut,
        profile.common, profile.hot, request.wrappedNative, sourceRequest.marketContext?.blocked) : undefined;
      const sourceAllowed = (a: Address, b: Address) => graph.allowed.has(pair(normal(a), normal(b)));
      rememberPriceSourceMetadata(pricePoolScope(client.deployment), known.map((pool, i) => ({
        pool, liquidityUsd: usd(graph.pools[i]),
      })));
      const now = Date.now(), ttl = getQuoteCacheSoftTtlMs(client.deployment.chainId);
      for (const [id, read] of reads) if ((s.reads.get(id)?.readAt ?? -1) <= read.readAt!) s.reads.set(id, read);
      const advertised = new Set(known.map(candidatePoolKey));
      for (const [id, read] of s.reads) if (!freshRead(read, now, ttl, advertised.has(id))) s.reads.delete(id);
      const currencies = unique([...local?.currencies ?? [], ...graph.paths.flat(), ...graph.pools.flatMap((p) => [p.token0!, p.token1!]), ZERO_ADDRESS, request.wrappedNative]);
      const pricePairs = priceBridgePairs(sourceRequest, profile, known);
      const connections = mergedPairConnections(currencies, new Set([...graph.allowed, ...pricePairs]), profile.wrappedNative, local);
      const { allowed, pairs } = connections;
      const knownPairs = new Set(known.filter((p) => p.protocol === 2).map((p) => `${p.source.toLowerCase()}:${pair(p.key.currency0, p.key.currency1)}`));
      const cached = await poolIdentityCache.read(client.deployment.chainId, request, hashes, pairs);active();
      // Static identities supplement configured probes; they never claim a pair is complete.
      known.push(...cached.filter((p) => p.protocol !== 2 || sourceAllowed(p.key.currency0, p.key.currency1)));
      const candidates = await client.discover({ ...request, intermediates: currencies }, { ...options.boundaries, current: () => { active();return true; },
        initCodeHashes: policy.poolInitCodeHashes, knownAddressPools: known.filter((p) => !isManagerPool(p.protocol)), knownV4Pools: known.filter((p) => isManagerPool(p.protocol)),
        poolReads: s.reads, pairAllowed: allowed, pairCurrencies: connections.targets,
        // Base paths already exist before HTTP completes. Probe their configured
        // V4 templates in the same read; the hot V2/V3 graph does not expand them.
        v2V3PairAllowed: allowed, v4TemplatesForPair: (source, a, b) => !sourceAllowed(a, b) || knownPairs.has(`${source.manager.toLowerCase()}:${pair(a, b)}`) ? [] : policy.v4TemplatesForPair(source, a, b),
        infinityTemplatesForPair: (source, a, b) => sourceAllowed(a, b) ? policy.infinityTemplatesForPair?.(source, a, b) ?? [] : [],
      });active();
      // Price-only state must survive transaction connectivity pruning (for
      // example, a direct child/parent trade does not itself use the USD bridge).
      const priceReads = [...s.reads.values()].filter((r) => !isManagerPool(r.pool.protocol)
        && pricePairs.has(pair(normal(r.pool.key.currency0), normal(r.pool.key.currency1))));
      if (priceReads.length) rememberPricePools(pricePoolScope(client.deployment), { ...candidates,
        pools: priceReads.map((r) => r.pool), depths: priceReads.map((r) => r.depth), depthStates: priceReads.map((r) => r.state),
        snapshots: priceReads.every((r) => r.snapshot) ? priceReads.map((r) => r.snapshot!) : undefined });
      poolIdentityCache.remember(client.deployment.chainId, request, hashes, s.reads.values());
      while (s.reads.size > 24_000) s.reads.delete(s.reads.keys().next().value!);
      return { ...candidates, ...(local ? {} : { currencyPaths: graph.paths }), sourcePruned: graph.pruned || chosen.length < (event?.unresolved.length ?? 0),
        discoveryComplete: candidates.discoveryComplete && event?.coverage !== 'partial' };
    };
    const pending = s.queue.catch(() => undefined).then(run);s.queue = pending;
    return pending;
  };
  return Object.assign(discover, { prepare });
}
