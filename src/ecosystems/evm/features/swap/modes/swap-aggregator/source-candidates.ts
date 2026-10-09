import type { AggregatorClient } from '../../../../domains/swap-aggregator/client';
import type { Candidates, DiscoveryRequest } from '../../../../domains/swap-aggregator/types';
import { getQuoteCacheSoftTtlMs } from '../../../../config/quote-lifetime';
import type { DirectoryDiscoveryConfig } from './directory-discovery';
import { createSourceDiscovery, makeSourceRequest, type SourceDiscoveryOptions } from './source-discovery';
import type { PoolSourceEvent, PoolSourceService, SourceProfile } from './pool-sources/types';
import { checkAborted } from './pool-sources/compat';
import { candidatePoolKey } from '../../../../domains/swap-aggregator/pool-address';

export function createSourceCandidates(service: PoolSourceService, profile: () => SourceProfile, policy: Omit<DirectoryDiscoveryConfig, 'directory'>) {
  const discover = createSourceDiscovery(policy);
  return async function* (request: DiscoveryRequest, client: AggregatorClient, options: SourceDiscoveryOptions & {
    fullOnly?: boolean; sourceLease?: AbortSignal;
    needsRecovery?: () => boolean; onSourceWait?: (waiting: boolean) => void;
  }): AsyncGenerator<Candidates> {
    options = { ...options, boundaries: { ...policy.boundaries?.(request.tokenIn, request.tokenOut), ...options.boundaries } };
    const sourceRequest = makeSourceRequest(request, client.deployment.chainId, options);
    let light: PoolSourceEvent | undefined, full: PoolSourceEvent | undefined, wake: (() => void) | undefined;
    const signal = () => wake?.();
    // A freshly requoted cached route already supplies the fast result. Only cold
    // searches need the light phase; amount refreshes wait for one full search.
    // A seed quote stops after light. Keep the same HTTP collection until full
    // settles or the selection changes; a real amount can attach without a restart.
    const lease = options.sourceLease;
    let fullDone = false;
    const releaseFull = () => { stopFull();lease?.removeEventListener('abort', releaseFull); };
    const stopFull = service.subscribe({ ...sourceRequest, type: 'full' }, (e) => {
      full = e;fullDone = true;lease?.removeEventListener('abort', releaseFull);signal();
    });
    if (!fullDone) lease?.addEventListener('abort', releaseFull, { once: true });
    const stops = [() => { if (!lease || lease.aborted || fullDone) releaseFull(); }];
    if (!options.fullOnly) stops.push(service.subscribe({ ...sourceRequest, type: 'light' }, (e) => { light = e;signal(); }));
    options.signal?.addEventListener('abort', signal);
    let lastVersion: string | undefined, readAt = 0, recoveryUsed = false;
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
        // A full snapshot already present supersedes pending light work.
        if (localPending || event!.candidateVersion !== lastVersion || Date.now() - readAt >= getQuoteCacheSoftTtlMs(client.deployment.chainId)) {
          localPending = false;
          const started = Date.now();
          try {
            const candidates = await discover(request, client, options, profile(), sourceRequest, event);
            lastVersion = event?.candidateVersion;readAt = started;
            const version = JSON.stringify([candidates.pools.map((pool, i) => [candidatePoolKey(pool), candidates.depths[i],
              candidates.depthStates[i], candidates.snapshots?.[i]]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
              candidates.currencyPaths], (_, v) => typeof v === 'bigint' ? v.toString() : v);
            if (version !== lastCandidates) { lastCandidates = version;yield candidates; }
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
    } finally { options.onSourceWait?.(false);options.signal?.removeEventListener('abort', signal);stops.forEach((stop) => stop()); }
  };
}
