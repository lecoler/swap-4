import type { Address } from 'viem';
import { ZERO_ADDRESS } from '../../../../config/chain-addresses';
import { getQuoteCacheSoftTtlMs } from '../../../../config/quote-lifetime';
import type { AggregatorClient } from '../../../../domains/swap-aggregator/client';
import type { PoolRead } from '../../../../domains/swap-aggregator/candidate-discovery';
import type { Boundary, Candidates, DiscoveryRequest, Pool } from '../../../../domains/swap-aggregator/types';
import type { DirectoryDiscoveryConfig } from './directory-discovery';
import { createPoolIdentityReader, type PoolHint } from './pool-identity';
import { mergePools, pair, unique } from './pool-sources/identity';
import { poolId, usd } from './pool-sources/identity';
import { computeV4PoolId } from '../../../../domains/swap-aggregator/pool-address';
import { pricePoolScope, rememberPriceSourceMetadata } from '../../../../domains/swap-aggregator/price-pools';
import { selectSourceGraph, selectSourcePools } from './pool-sources/selection';
import type { PoolSourceEvent, PoolSourceRequest, SourcePool, SourceProfile } from './pool-sources/types';
import { checkAborted } from './pool-sources/compat';
import { localPairScope } from '../../../../domains/swap-aggregator/local-pair-scope';
import { poolIdentityCache, poolIdentityScope } from '../../../../domains/swap-aggregator/pool-identity-cache';

export interface SourceDiscoveryOptions { current: () => boolean; signal?: AbortSignal; boundaries?: { first?: Boundary; last?: Boundary }; discoveryTokens?: readonly Address[]; discoveryPools?: readonly Pool[] }
export function makeSourceRequest(request: DiscoveryRequest, chainId: number, options: SourceDiscoveryOptions): PoolSourceRequest {
  const first = options.boundaries?.first, last = options.boundaries?.last;
  return { chainId, tokenIn: request.tokenIn.toLowerCase() as Address, tokenOut: request.tokenOut.toLowerCase() as Address,
    marketContext: { input: (first?.enabled ? first.tokenOut : request.tokenIn).toLowerCase() as Address,
      output: (last?.enabled ? last.tokenIn : request.tokenOut).toLowerCase() as Address,
      fixedHops: Number(!!first?.enabled) + Number(!!last?.enabled),
      blocked: unique([...(first?.enabled ? [first.tokenIn] : []), ...(last?.enabled ? [last.tokenOut] : [])]),
      fundraising: unique([...(options.discoveryTokens ?? []), ...(first?.enabled ? [first.tokenOut] : []), ...(last?.enabled ? [last.tokenIn] : [])]) } };
}
/** Local and HTTP stages share a serialized, short-lived state cache for each chain/configuration. */
export function createSourceDiscovery(policy: Omit<DirectoryDiscoveryConfig, 'directory'>) {
  const identities = createPoolIdentityReader(policy.poolInitCodeHashes);
  const sessions = new Map<string, { reads: Map<string, PoolRead>; queue: Promise<unknown> }>();
  return (request: DiscoveryRequest, client: AggregatorClient, options: SourceDiscoveryOptions, profile: SourceProfile,
    sourceRequest: PoolSourceRequest, event?: PoolSourceEvent): Promise<Candidates> => {
    const hashes = policy.poolInitCodeHashes ?? {};
    const key = JSON.stringify([client.deployment, poolIdentityScope(client.deployment.chainId, request, hashes)]);
    let session = sessions.get(key);if (!session) { session = { reads: new Map(), queue: Promise.resolve() };sessions.set(key, session); }
    const s = session;
    const run = async () => {
      const active = () => { checkAborted(options.signal);if (!options.current()) throw new DOMException('Discovery superseded', 'AbortError'); };
      active();
      const seeds: SourcePool[] = (options.discoveryPools ?? []).filter(p =>
        p.protocol === 0 ? request.v2Sources.some(s => s.factory.toLowerCase() === p.source.toLowerCase())
          : p.protocol === 1 ? request.v3Sources.some(s => s.factory.toLowerCase() === p.source.toLowerCase())
            : p.protocol === 2 && request.v4Sources.some(s => s.manager.toLowerCase() === p.source.toLowerCase())).map(p => ({
        id: p.protocol === 2 ? computeV4PoolId(p.key) : p.pool.toLowerCase() as Address,
        protocol: p.protocol as 0 | 1 | 2, manager: p.protocol === 2 ? p.source.toLowerCase() as Address : undefined,
        key: p.protocol === 2 ? { ...p.key, currency0: p.key.currency0.toLowerCase() as Address,
          currency1: p.key.currency1.toLowerCase() as Address, hooks: p.key.hooks.toLowerCase() as Address } : undefined, fee: p.key.fee,
        token0: p.key.currency0.toLowerCase() as Address, token1: p.key.currency1.toLowerCase() as Address,
        queriedTokens: unique([request.tokenIn, request.tokenOut].filter(t => [p.key.currency0.toLowerCase(), p.key.currency1.toLowerCase()].includes(t.toLowerCase()))),
        observations: [], sources: [],
      }));
      const protectedIds = new Set(seeds.map(poolId));
      const seedById = new Map(seeds.map(p => [poolId(p), p]));
      const compatible = (p:SourcePool) => { const seed = seedById.get(poolId(p));return !seed ||
        (p.protocol === undefined || p.protocol === seed.protocol) && (!p.token0 || p.token0 === seed.token0) && (!p.token1 || p.token1 === seed.token1); };
      // Conflicting HTTP hints cannot erase a pool identity already read by the classifier.
      let metadata = mergePools([event?.pools.filter(compatible) ?? [], event?.unresolved.filter(compatible) ?? [], seeds]);
      const targets = unique([sourceRequest.marketContext?.input ?? request.tokenIn, sourceRequest.marketContext?.output ?? request.tokenOut,
        ...metadata.flatMap(p => p.queriedTokens)]);
      const chosen = mergePools(targets.map(token => selectSourcePools(metadata.filter(p => p.id.length === 42 &&
        (p.queriedTokens.includes(token) || p.token0 === token || p.token1 === token)), 8, protectedIds)));
      const hints: PoolHint[] = chosen.flatMap(p => (p.protocol === 0 || p.protocol === 1 ? [p.protocol] as const : p.protocol === undefined ? [0, 1] as const : []).map(protocol =>
        ({ protocol, address: p.id as Address, token0: p.token0, token1: p.token1, fee: p.fee,
          tokens: new Set(p.queriedTokens.length ? p.queriedTokens : unique([p.token0!, p.token1!].filter(Boolean))) })));
      const verified = await identities(request, client, hints, options.current);active();
      const byAddress = new Map(verified.map(p => [p.pool, p]));
      metadata = metadata.flatMap(p => {
        if (p.protocol === 2) return p.key && p.manager && request.v4Sources.some(s => s.manager.toLowerCase() === p.manager) ? [p] : [];
        const v = byAddress.get(p.id as Address);return v ? [{ ...p, protocol: v.protocol as 0 | 1, token0: v.key.currency0, token1: v.key.currency1,
          fee: v.protocol === 0 ? p.fee : v.key.fee }] : [];
      });
      const graph = selectSourceGraph(sourceRequest, profile, metadata, protectedIds);
      const normal = (a: Address) => (a.toLowerCase() === ZERO_ADDRESS ? profile.wrappedNative : a).toLowerCase() as Address;
      const local = request.v2Sources.length || request.v3Sources.length ? localPairScope(
        sourceRequest.marketContext?.input ?? request.tokenIn, sourceRequest.marketContext?.output ?? request.tokenOut,
        profile.common, profile.hot, request.wrappedNative, sourceRequest.marketContext?.blocked) : undefined;
      const sourceAllowed = (a: Address, b: Address) => graph.allowed.has(pair(normal(a), normal(b)));
      const allowed = (a: Address, b: Address) => sourceAllowed(a, b) || !!local?.allowed(a, b);
      const known: Pool[] = graph.pools.map(p => {
        if (p.protocol !== 2) return byAddress.get(p.id as Address)!;
        const i = request.v4Sources.findIndex(s => s.manager.toLowerCase() === p.manager);
        return { protocol: 2, source: p.manager!, reader: request.v4Sources[i].stateView, sourceIndex: BigInt(i), pool: ZERO_ADDRESS, key: p.key! };
      });
      rememberPriceSourceMetadata(pricePoolScope(client.deployment), known.map((pool, i) => ({
        pool, liquidityUsd: usd(graph.pools[i]),
      })));
      const now = Date.now(), ttl = getQuoteCacheSoftTtlMs(client.deployment.chainId);
      for (const [id, read] of s.reads) if (read.readAt === undefined || now < read.readAt || now - read.readAt >= ttl) s.reads.delete(id);
      const currencies = unique([...local?.currencies ?? [], ...graph.paths.flat(), ...graph.pools.flatMap((p) => [p.token0!, p.token1!]), ZERO_ADDRESS, request.wrappedNative]);
      const pairs: [Address, Address][] = [];
      for (let i = 0; i < currencies.length; i++) for (let j = i + 1; j < currencies.length; j++)
        if (allowed(currencies[i], currencies[j])) pairs.push([currencies[i], currencies[j]]);
      const knownPairs = new Set(known.filter(p => p.protocol === 2).map(p => `${p.source.toLowerCase()}:${pair(p.key.currency0, p.key.currency1)}`));
      const cached = await poolIdentityCache.read(client.deployment.chainId, request, hashes, pairs);active();
      // Static identities supplement configured probes; they never claim a pair is complete.
      known.push(...cached.filter((p) => p.protocol !== 2 || !!event && sourceAllowed(p.key.currency0, p.key.currency1)));
      for (const covered of event?.directoryPairs ?? []) for (const source of request.v4Sources)
        if (profile.managers.includes(source.manager.toLowerCase() as Address)) knownPairs.add(`${source.manager.toLowerCase()}:${covered}`);
      const candidates = await client.discover({ ...request, intermediates: currencies }, { ...options.boundaries, current: () => { active();return true; },
        initCodeHashes: policy.poolInitCodeHashes, knownAddressPools: known.filter(p => p.protocol !== 2), knownV4Pools: known.filter(p => p.protocol === 2),
        poolReads: s.reads, pairAllowed: allowed, pairCurrencies: a => currencies.filter(b => allowed(a, b)),
        v2V3PairAllowed: allowed, v4TemplatesForPair: (source, a, b) => !event || !sourceAllowed(a, b) || knownPairs.has(`${source.manager.toLowerCase()}:${pair(a, b)}`) ? [] : policy.v4TemplatesForPair(source, a, b),
      });active();
      poolIdentityCache.remember(client.deployment.chainId, request, hashes, s.reads.values());
      while (s.reads.size > 24_000) s.reads.delete(s.reads.keys().next().value!);
      return { ...candidates, ...(local ? {} : { currencyPaths: graph.paths }), sourcePruned: graph.pruned || chosen.length < (event?.unresolved.length ?? 0),
        discoveryComplete: candidates.discoveryComplete && event?.coverage !== 'partial' };
    };
    const pending = s.queue.catch(() => undefined).then(run);s.queue = pending;
    while (sessions.size > 24) sessions.delete(sessions.keys().next().value!);
    return pending;
  };
}
