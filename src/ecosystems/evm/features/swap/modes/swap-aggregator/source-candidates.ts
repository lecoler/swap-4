import type { AggregatorClient } from '../../../../domains/swap-aggregator/client';
import type { CandidateStage, DiscoveryRequest, KnownPoolRoutes } from '../../../../domains/swap-aggregator/types';
import { getQuoteCacheSoftTtlMs, getSwapRefreshIntervalMs } from '../../../../config/quote-lifetime';
import type { DirectoryDiscoveryConfig } from './directory-discovery';
import { createSourceDiscovery, makeSourceRequest, type SourceDiscoveryOptions } from './source-discovery';
import type { PoolSourceEvent, PoolSourceService, SourceProfile } from './pool-sources/types';
import { checkAborted } from './pool-sources/compat';
import { candidatePoolKey, isManagerPool, managerPoolId } from '../../../../domains/swap-aggregator/pool-address';
import { sourceFastRoutes } from './source-fast-routes';
import { poolId } from './pool-sources/identity';
import { selectSourceGraph } from './pool-sources/selection';
import { ZERO_ADDRESS } from '../../../../config/chain-addresses';

export function createSourceCandidates(service: PoolSourceService, profile: () => SourceProfile, policy: Omit<DirectoryDiscoveryConfig, 'directory'>) {
  const discover = createSourceDiscovery(policy);
  return async function* (request: DiscoveryRequest, client: AggregatorClient, options: SourceDiscoveryOptions & {
    fullOnly?: boolean; sourceLease?: AbortSignal; prepareFull?: boolean;
    fastRoutes?: Promise<KnownPoolRoutes | undefined>;
    needsRecovery?: () => boolean; onSourceWait?: (waiting: boolean) => void;
  }): AsyncGenerator<CandidateStage> {
    options = { ...options, boundaries: { ...policy.boundaries?.(request.tokenIn, request.tokenOut), ...options.boundaries } };
    const sourceRequest = makeSourceRequest(request, client.deployment.chainId, options);
    let light: PoolSourceEvent | undefined, full: PoolSourceEvent | undefined, wake: (() => void) | undefined;
    const signal = () => wake?.();
    let closed = false;
    const onlyFull = !!options.fullOnly;
    let fastPending = !!options.fastRoutes, initialFast: KnownPoolRoutes | undefined;
    void options.fastRoutes?.then((routes) => { initialFast = routes;fastPending = false;signal(); }, () => { fastPending = false;signal(); });
    let discovering = false;
    let preparedFull: ReturnType<typeof discover.prepare> | undefined;
    const discoveryOptions = { ...options, current: () => !closed && options.current() };
    const prepareFull = () => {
      if (closed || discovering || !full || preparedFull || options.prepareFull === false || options.signal?.aborted || !options.current()) return;
      preparedFull = discover.prepare(request, client, discoveryOptions, profile(), sourceRequest, full);
      // The generator may be closed while its consumer is still quoting light.
      // Observe cancellation now; discovery consumes the original outcome later.
      void preparedFull.catch(() => undefined);
    };
    // A same-amount maintenance refresh can use full only. Seeds and changed
    // amounts still consume incremental sources to replace a shallow route.
    // A seed quote stops after light. Keep the same HTTP collection until full
    // settles or the selection changes; a real amount can attach without a restart.
    const lease = options.sourceLease;
    const releaseFull = () => { stopFull();lease?.removeEventListener('abort', releaseFull); };
    const stopFull = service.subscribe({ ...sourceRequest, type: 'full' }, (e) => {
      full = e;lease?.removeEventListener('abort', releaseFull);prepareFull();signal();
    });
    if (!full) lease?.addEventListener('abort', releaseFull, { once: true });
    const stops = [() => { if (!lease || lease.aborted || full) releaseFull(); }];
    if (!options.fullOnly) stops.push(service.subscribe({ ...sourceRequest, type: 'light' }, (e) => { light = e;signal(); }));
    options.signal?.addEventListener('abort', signal);
    let lastVersion: string | undefined, readAt = 0, identityUpdates = 0;
    const followedVersions = new Set<string>();
    const attemptedIdentities = new Set<string>();
    const endpoints = new Set([sourceRequest.marketContext?.input ?? request.tokenIn,
      sourceRequest.marketContext?.output ?? request.tokenOut].map((t) => t.toLowerCase()));
    const common = new Set([...profile().common, request.wrappedNative, ZERO_ADDRESS].map((t) => t.toLowerCase()));
    const ordinaryEndpoints = [...endpoints].filter((t) => !common.has(t));
    const priorityEndpoints = ordinaryEndpoints.length ? new Set(ordinaryEndpoints) : endpoints;
    const graphVersion = (event: PoolSourceEvent) => JSON.stringify([
      selectSourceGraph(sourceRequest, profile(), event.pools, undefined, event.pairs).pools
        .map((p) => [poolId(p), p.protocol, p.token0, p.token1, p.fee, p.key, p.infinityKey])
        .sort((a, b) => String(a[0]).localeCompare(String(b[0]))), event.pairs,
    ]);
    let processedGraph: string | undefined, nextComparisonAt = 0;
    const initialPools = new Set<string>();
    const missingEndpoints = (event: PoolSourceEvent) => selectSourceGraph(sourceRequest, profile(),
      event.pools.filter((p) => priorityEndpoints.has(p.token0!) || priorityEndpoints.has(p.token1!)), undefined, event.pairs).pools.filter((p) =>
      (p.protocol === 2 && !p.key && request.v4Sources.some((s) => s.manager.toLowerCase() === p.manager)
        || (p.protocol === 4 || p.protocol === 5) && !p.infinityKey
          && request.infinitySources?.some((s) => s.protocol === p.protocol && s.manager.toLowerCase() === p.manager))
      && !attemptedIdentities.has(poolId(p)));
    let lastFast: string | undefined, fastCount = 0;
    const fastEndpoints = new Set<string>();
    const fastRoutes = (event: PoolSourceEvent, allowFull = false) => {
      if (onlyFull || fastCount >= 3 || event.type === 'full' && !allowFull) return;
      // A route API supplies a small execution graph. Pool-list sources can
      // contain many thin alternatives; compare their live snapshots normally.
      const routes = sourceFastRoutes(request, request.v2Sources.length || request.v3Sources.length
        ? { ...event, pools: event.pools.filter((p) => p.sources.includes('transit')) } : event,
      policy.poolInitCodeHashes ?? {}, options.boundaries);
      const identity = routes?.pools.map(candidatePoolKey).sort().join('|');
      if (!routes || identity === lastFast) return;
      const endpointPools = routes.pools.filter((p) => priorityEndpoints.has(p.key.currency0.toLowerCase()) || priorityEndpoints.has(p.key.currency1.toLowerCase())).map(candidatePoolKey);
      // Common bridge metadata often arrives in many pages. A successful fast
      // quote only needs another early search for a newly learned endpoint pool;
      // full still merges and prices all bridge additions together.
      if (fastCount && options.needsRecovery?.() === false && endpointPools.every((id) => fastEndpoints.has(id))) return;
      endpointPools.forEach((id) => fastEndpoints.add(id));
      lastFast = identity;fastCount++;return routes;
    };
    const followLight = (event: PoolSourceEvent) => {
      if (full || event.settled || onlyFull || followedVersions.has(event.candidateVersion)) return;
      followedVersions.add(event.candidateVersion);
      // Metadata-only pages must not exhaust the opportunities to learn a new
      // endpoint. RPC work is bounded separately; collection has its own deadline.
      stops.push(service.subscribe({ ...sourceRequest, type: 'light', afterVersion: event.candidateVersion }, (e) => { light = e;signal(); }));
    };
    const canReadLocal = request.v2Sources.length > 0 || request.v3Sources.length > 0;
    // A cached route has already supplied this amount's first quote. Wait for
    // its retained graph instead of starting another template-only discovery.
    let localPending = !onlyFull && !options.fastRoutes && options.needsRecovery?.() !== false && canReadLocal;
    let awaitingFast = !!options.fastRoutes;
    let lastCandidates: string | undefined;
    let waitingForRouteSource = false;
    try {
      for (;;) {
        checkAborted(options.signal);if (!options.current()) throw new DOMException('Discovery superseded', 'AbortError');
        if (awaitingFast && !full) {
          if (!fastPending) {
            awaitingFast = false;
            if (initialFast) {
              initialFast.pools.forEach((p) => initialPools.add(`${isManagerPool(p.protocol) ? p.source : ''}:${isManagerPool(p.protocol) ? managerPoolId(p) : p.pool}`.toLowerCase()));
              lastFast = initialFast.pools.map(candidatePoolKey).sort().join('|');fastCount++;
              initialFast.pools.filter((p) => priorityEndpoints.has(p.key.currency0.toLowerCase()) || priorityEndpoints.has(p.key.currency1.toLowerCase()))
                .forEach((p) => fastEndpoints.add(candidatePoolKey(p)));
              nextComparisonAt = Date.now() + getSwapRefreshIntervalMs(client.deployment.chainId, 'quote');
              yield initialFast;
            }
            localPending = !onlyFull && !(initialFast && options.needsRecovery?.() === false) && canReadLocal;
          } else {
            // The fast route is already an RPC. A seed takeover waits for it
            // instead of cancelling metadata and starting the same work again.
            await new Promise<void>((resolve) => { wake = resolve;if (full || options.signal?.aborted) resolve(); });
            wake = undefined;continue;
          }
        }
        const event = full ?? (onlyFull || awaitingFast ? undefined : light);
        if (!event && !localPending) {
          await new Promise<void>((resolve) => {
            wake = resolve;options.onSourceWait?.(true);
            if (options.signal?.aborted) resolve();
          });
          wake = undefined;options.onSourceWait?.(false);continue;
        }
        if (event?.type === 'light' && options.needsRecovery?.() === false) {
          const graph = graphVersion(event);
          const repeatsFast = !processedGraph && initialPools.size > 0 && !event.pairs?.length
            && event.pools.every((p) => initialPools.has(poolId(p).toLowerCase()));
          if (graph === processedGraph || repeatsFast) { light = undefined;followLight(event);continue; }
          // Use the existing chain quote cadence for background comparisons.
          // Metadata keeps collecting; full/abort wakes this wait immediately.
          if (Date.now() < nextComparisonAt) {
            followLight(event);
            const timer = setTimeout(signal, nextComparisonAt - Date.now());
            await new Promise<void>((resolve) => { wake = resolve;if (full || options.signal?.aborted) resolve(); });
            clearTimeout(timer);wake = undefined;continue;
          }
        }
        light = undefined;
        if (waitingForRouteSource && event?.type === 'light' && event.sources.some((s) => s.source === 'transit' && s.status === 'pending')) {
          followLight(event);continue;
        }
        const missing = event?.type === 'light' && identityUpdates < 3 ? missingEndpoints(event) : [];
        const resolveEndpointIdentities = missing.length > 0;
        if (event?.type === 'light') {
          // Complete the advertised endpoint before spending another fast batch
          // on the same incomplete graph of ordinary pools.
          const routes = resolveEndpointIdentities ? undefined : fastRoutes(event);
          if (routes) {
            nextComparisonAt = Date.now() + getSwapRefreshIntervalMs(client.deployment.chainId, 'quote');
            yield routes;
            if (full) { localPending = false;continue; }
            // Follow incoming endpoint evidence even after a valid quote. An
            // already-pending local comparison still gets its own turn below.
            if (options.needsRecovery?.() === false) { followLight(event);continue; }
          }
          // Compare changed usable graphs in coalesced rounds; full includes
          // all remaining updates after the early comparison budget is used.
          if (!resolveEndpointIdentities && options.needsRecovery?.() === false && identityUpdates >= 3) { followLight(event);continue; }
        }
        // A full snapshot already present supersedes pending light work.
        // Full also resolves identities deferred by light, even when the HTTP
        // pool list is unchanged. Shared reads still avoid duplicate depth RPCs.
        if (localPending || event?.type === 'full' || event!.candidateVersion !== lastVersion || Date.now() - readAt >= getQuoteCacheSoftTtlMs(client.deployment.chainId)) {
          localPending = false;
          const started = Date.now();
          nextComparisonAt = started + getSwapRefreshIntervalMs(client.deployment.chainId, 'quote');
          if (event?.type === 'light') followLight(event);
          try {
            let completed = false;
            if (event?.type === 'light') { identityUpdates++;missing.forEach((p) => attemptedIdentities.add(poolId(p))); }
            discovering = true;
            if (event?.type === 'full') preparedFull ??= discover.prepare(request, client, discoveryOptions, profile(), sourceRequest, event);
            const pending = discover(request, client, { ...discoveryOptions, resolveEndpointIdentities }, profile(), sourceRequest, event,
              event?.type === 'full' ? preparedFull : undefined).then(
              (candidates) => { completed = true;signal();return { candidates }; },
              (error: unknown) => { completed = true;signal();return { error }; });
            // The depth read remains shared with full, but a ready exact API
            // route can quote immediately instead of queuing behind that RPC.
            while (!completed) {
              checkAborted(options.signal);if (!options.current()) throw new DOMException('Discovery superseded', 'AbortError');
              const ready: PoolSourceEvent | undefined = full ?? light;
              if (ready) {
                const needsIdentity = ready.type === 'light' && identityUpdates < 3 && missingEndpoints(ready).length > 0;
                const routes = resolveEndpointIdentities || needsIdentity ? undefined : fastRoutes(ready, event?.type !== 'full' && lastCandidates === undefined);
                if (routes) {
                  if (ready === light) light = undefined;
                  yield routes;
                  followLight(ready);
                }
              }
              if (!completed) await new Promise<void>((resolve) => { wake = resolve;if (options.signal?.aborted) resolve(); });
              wake = undefined;
            }
            const result = await pending;
            discovering = false;prepareFull();
            if ('error' in result) throw result.error;
            const candidates = result.candidates;
            if (event) processedGraph = graphVersion(event);
            lastVersion = event?.candidateVersion;readAt = started;
            const version = JSON.stringify([candidates.pools.map((pool, i) => [candidatePoolKey(pool), candidates.depths[i],
              candidates.depthStates[i], candidates.snapshots?.[i]]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
              candidates.currencyPaths], (_, v) => typeof v === 'bigint' ? v.toString() : v);
            // A fast quote may use a thin pool. Never discard a completed local
            // amount-aware comparison merely because that fast quote succeeded.
            if (version !== lastCandidates) {
              // A template-only custom-Hook endpoint has no competing price
              // evidence yet. Let the configured route source arrive first;
              // on failure/deadline the same pools remain available to full.
              const sourceProfile = profile();
              const isolatedHook = !event && !options.boundaries?.first?.enabled && !options.boundaries?.last?.enabled
                && [...endpoints].filter((t) => !sourceProfile.common.some((c) => c.toLowerCase() === t)).some((t) => {
                  const pools = candidates.pools.filter((p) => [p.key.currency0.toLowerCase(), p.key.currency1.toLowerCase()].includes(t));
                  return pools.length > 0 && pools.every((p) => isManagerPool(p.protocol) && p.key.hooks.toLowerCase() !== ZERO_ADDRESS
                    && !options.discoveryPools?.some((known) => candidatePoolKey(known) === candidatePoolKey(p)));
                });
              if (isolatedHook && sourceProfile.transit) { waitingForRouteSource = true;continue; }
              lastCandidates = version;
              yield candidates;
            }
          } catch (error) {
            discovering = false;prepareFull();
            checkAborted(options.signal);
            if (!options.current() || event?.type === 'full') throw error;
            // A failed light read must not prevent full from supplying a working route.
          }
        }
        if (event?.type === 'full') return;
        if (event) followLight(event);
      }
    } finally { closed = true;options.onSourceWait?.(false);options.signal?.removeEventListener('abort', signal);stops.forEach((stop) => stop()); }
  };
}
