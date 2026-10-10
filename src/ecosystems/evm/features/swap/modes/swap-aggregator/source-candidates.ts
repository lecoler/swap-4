import type { AggregatorClient } from '../../../../domains/swap-aggregator/client';
import type { CandidateStage, DiscoveryRequest } from '../../../../domains/swap-aggregator/types';
import { getQuoteCacheSoftTtlMs } from '../../../../config/quote-lifetime';
import type { DirectoryDiscoveryConfig } from './directory-discovery';
import { createSourceDiscovery, makeSourceRequest, type SourceDiscoveryOptions } from './source-discovery';
import type { PoolSourceEvent, PoolSourceService, SourceProfile } from './pool-sources/types';
import { checkAborted } from './pool-sources/compat';
import { candidatePoolKey } from '../../../../domains/swap-aggregator/pool-address';
import { sourceFastRoutes } from './source-fast-routes';
import { transitSample } from './pool-sources/transit';

export function createSourceCandidates(service: PoolSourceService, profile: () => SourceProfile, policy: Omit<DirectoryDiscoveryConfig, 'directory'>) {
  const discover = createSourceDiscovery(policy);
  return async function* (request: DiscoveryRequest, client: AggregatorClient, options: SourceDiscoveryOptions & {
    fullOnly?: boolean; sourceLease?: AbortSignal; prepareFull?: boolean;
    needsRecovery?: () => boolean; onSourceWait?: (waiting: boolean) => void;
  }): AsyncGenerator<CandidateStage> {
    options = { ...options, boundaries: { ...policy.boundaries?.(request.tokenIn, request.tokenOut), ...options.boundaries } };
    const sourceRequest = makeSourceRequest(request, client.deployment.chainId, options);
    let light: PoolSourceEvent | undefined, full: PoolSourceEvent | undefined, wake: (() => void) | undefined;
    const signal = () => wake?.();
    let closed = false;
    let preparedFull: ReturnType<typeof discover.prepare> | undefined;
    const discoveryOptions = { ...options, current: () => !closed && options.current() };
    const prepareFull = () => {
      if (closed || !full || preparedFull || options.prepareFull === false || options.signal?.aborted || !options.current()) return;
      preparedFull = discover.prepare(request, client, discoveryOptions, profile(), sourceRequest, full);
      // The generator may be closed while its consumer is still quoting light.
      // Observe cancellation now; discovery consumes the original outcome later.
      void preparedFull.catch(() => undefined);
    };
    // A freshly requoted cached route already supplies the fast result. Only cold
    // searches need the light phase; amount refreshes wait for one full search.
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
    let lastVersion: string | undefined, readAt = 0, recoveryUsed = false;
    const preferSource = !!profile().transit && !!transitSample(sourceRequest, profile());
    let fastPending = !options.fullOnly && preferSource;
    let localPending = !options.fullOnly && (request.v2Sources.length > 0 || request.v3Sources.length > 0);
    let lastCandidates: string | undefined;
    try {
      for (;;) {
        checkAborted(options.signal);if (!options.current()) throw new DOMException('Discovery superseded', 'AbortError');
        // Local discovery may already have supplied the fast quote. In that
        // case light adds no first-result benefit: merge HTTP additions once
        // at full. Keep light available when the local quote failed.
        if (lastCandidates !== undefined && options.needsRecovery?.() === false) light = undefined;
        const event = full ?? light;
        if (!event && !localPending) {
          await new Promise<void>((resolve) => {
            wake = resolve;options.onSourceWait?.(true);
            if (options.signal?.aborted) resolve();
          });
          wake = undefined;options.onSourceWait?.(false);continue;
        }
        light = undefined;
        if (fastPending && event && options.needsRecovery?.() !== false) {
          const routes = sourceFastRoutes(request, event, policy.poolInitCodeHashes ?? {}, options.boundaries);
          if (routes) {
            fastPending = false;
            yield routes;
            // Keep broad local reads off the successful fast path. Full's
            // immutable identities may already be preparing in parallel.
            if (options.needsRecovery?.() === false && event.type !== 'full') { localPending = false;continue; }
          }
        }
        // A full snapshot already present supersedes pending light work.
        // Full also resolves identities deferred by light, even when the HTTP
        // pool list is unchanged. Shared reads still avoid duplicate depth RPCs.
        if (localPending || event?.type === 'full' || event!.candidateVersion !== lastVersion || Date.now() - readAt >= getQuoteCacheSoftTtlMs(client.deployment.chainId)) {
          localPending = false;
          const started = Date.now();
          try {
            let completed = false, quotedWhileReading = false;
            if (event?.type === 'full') preparedFull ??= discover.prepare(request, client, discoveryOptions, profile(), sourceRequest, event);
            const pending = discover(request, client, discoveryOptions, profile(), sourceRequest, event,
              event?.type === 'full' ? preparedFull : undefined).then(
              (candidates) => { completed = true;signal();return { candidates }; },
              (error: unknown) => { completed = true;signal();return { error }; });
            // The depth read remains shared with full, but a ready exact API
            // route can quote immediately instead of queuing behind that RPC.
            while (!completed) {
              checkAborted(options.signal);if (!options.current()) throw new DOMException('Discovery superseded', 'AbortError');
              const ready: PoolSourceEvent | undefined = full ?? light;
              if (fastPending && ready && options.needsRecovery?.() !== false) {
                const routes = sourceFastRoutes(request, ready, policy.poolInitCodeHashes ?? {}, options.boundaries);
                if (routes) {
                  fastPending = false;quotedWhileReading = true;
                  if (ready === light) light = undefined;
                  yield routes;
                }
              }
              if (!completed) await new Promise<void>((resolve) => { wake = resolve;if (options.signal?.aborted) resolve(); });
              wake = undefined;
            }
            const result = await pending;
            if ('error' in result) throw result.error;
            const candidates = result.candidates;
            lastVersion = event?.candidateVersion;readAt = started;
            const version = JSON.stringify([candidates.pools.map((pool, i) => [candidatePoolKey(pool), candidates.depths[i],
              candidates.depthStates[i], candidates.snapshots?.[i]]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
              candidates.currencyPaths], (_, v) => typeof v === 'bigint' ? v.toString() : v);
            if (version !== lastCandidates && (!quotedWhileReading || event?.type === 'full' || options.needsRecovery?.() !== false)) {
              lastCandidates = version;
              yield candidates;
            }
          } catch (error) {
            checkAborted(options.signal);
            if (!options.current() || event?.type === 'full') throw error;
            // A failed light read must not prevent full from supplying a working route.
          }
        }
        if (event?.type === 'full') return;
        if (event && !full && !recoveryUsed && options.needsRecovery?.()) {
          recoveryUsed = true;
          stops.push(service.subscribe({ ...sourceRequest, type: 'light', afterVersion: event.candidateVersion }, (e) => { light = e;signal(); }));
        }
      }
    } finally { closed = true;options.onSourceWait?.(false);options.signal?.removeEventListener('abort', signal);stops.forEach((stop) => stop()); }
  };
}
