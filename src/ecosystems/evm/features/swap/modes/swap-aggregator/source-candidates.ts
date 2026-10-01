import type { AggregatorClient } from '../../../../domains/swap-aggregator/client';
import type { Candidates, DiscoveryRequest } from '../../../../domains/swap-aggregator/types';
import { getQuoteCacheSoftTtlMs } from '../../../../config/quote-lifetime';
import type { DirectoryDiscoveryConfig } from './directory-discovery';
import { createSourceDiscovery, makeSourceRequest, type SourceDiscoveryOptions } from './source-discovery';
import type { PoolSourceEvent, PoolSourceRequest, PoolSourceService, SourceProfile } from './pool-sources/types';
import { checkAborted } from './pool-sources/compat';

export function createSourceCandidates(service: PoolSourceService, profile: () => SourceProfile, policy: Omit<DirectoryDiscoveryConfig, 'directory'>) {
  const discover = createSourceDiscovery(policy);
  return async function* (request: DiscoveryRequest, client: AggregatorClient, options: SourceDiscoveryOptions & {
    fullOnly?: boolean;
    quoteContext: NonNullable<PoolSourceRequest['quoteContext']>;
  }): AsyncGenerator<Candidates> {
    options = { ...options, boundaries: { ...policy.boundaries?.(request.tokenIn, request.tokenOut), ...options.boundaries } };
    const sourceRequest = { ...makeSourceRequest(request, client.deployment.chainId, options), quoteContext: options.quoteContext };
    let light: PoolSourceEvent | undefined, full: PoolSourceEvent | undefined, wake: (() => void) | undefined;
    const signal = () => wake?.();
    // A freshly requoted cached route already supplies the fast result. Only cold
    // searches need the light phase; amount refreshes wait for one full search.
    const stops = [service.subscribe({ ...sourceRequest, type: 'full' }, e => { full = e;signal(); })];
    if (!options.fullOnly) stops.push(service.subscribe({ ...sourceRequest, type: 'light' }, e => { light = e;signal(); }));
    options.signal?.addEventListener('abort', signal);
    let lastVersion: string | undefined, readAt = 0;
    try {
      for (;;) {
        checkAborted(options.signal);if (!options.current()) throw new DOMException('Discovery superseded', 'AbortError');
        const event = full ?? light;
        if (!event) { await new Promise<void>(resolve => { wake = resolve; });wake = undefined;continue; }
        light = undefined;
        // A full snapshot already present supersedes pending light work.
        if (event.candidateVersion !== lastVersion || Date.now() - readAt >= getQuoteCacheSoftTtlMs(client.deployment.chainId)) {
          const started = Date.now();
          try {
            const candidates = await discover(request, client, options, profile(), sourceRequest, event);
            lastVersion = event.candidateVersion;readAt = started;yield candidates;
          } catch (error) {
            checkAborted(options.signal);
            if (!options.current() || event.type === 'full') throw error;
            // A failed light read must not prevent full from supplying a working route.
          }
        }
        if (event.type === 'full') return;
      }
    } finally { options.signal?.removeEventListener('abort', signal);stops.forEach(stop => stop()); }
  };
}
