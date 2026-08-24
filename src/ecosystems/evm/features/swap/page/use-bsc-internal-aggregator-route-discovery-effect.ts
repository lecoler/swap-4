import type { QuoteRequestContext } from '../../../domains/quotes/quote-source';
import type { InternalPoolMatch } from '../../../domains/quotes/internal/internal-pool-types';
import { useBestRouteDiscoveryEffect } from './use-best-route-discovery-effect';

export const BSC_INTERNAL_AGGREGATOR_ROUTE_DISCOVERY_DEBOUNCE_MS = 100;
export const BSC_INTERNAL_AGGREGATOR_ROUTE_DISCOVERY_INTERVAL_MS = 30_000;

export interface BscInternalAggregatorRouteDiscoveryEffectInput {
  enabled?: boolean;
  currentQuoteKey: string;
  match?: InternalPoolMatch;
  pollingQuoteContext?: QuoteRequestContext;
  quotePollingSubmitting: boolean;
  onRouteChanged: (requestKey: string) => void;
}

let runtimePromise: Promise<
  typeof import('./bsc-internal-aggregator-route-discovery-runtime')
> | undefined;

export function preloadBscInternalAggregatorRouteDiscoveryRuntime() {
  runtimePromise ??= import('./bsc-internal-aggregator-route-discovery-runtime').catch((error) => {
    runtimePromise = undefined;
    throw error;
  });
  return runtimePromise;
}

export function useBscInternalAggregatorRouteDiscoveryEffect(
  input: BscInternalAggregatorRouteDiscoveryEffectInput,
): void {
  const enabled = input.enabled !== false;
  const context = enabled && input.match && input.pollingQuoteContext?.internalAggregatorIntent
    ? { match: input.match, quote: input.pollingQuoteContext }
    : undefined;
  useBestRouteDiscoveryEffect({
    idPrefix: 'bsc-internal-aggregator-route-discovery',
    currentQuoteKey: input.currentQuoteKey,
    context,
    enabled: Boolean(context),
    submitting: input.quotePollingSubmitting,
    debounceMs: BSC_INTERNAL_AGGREGATOR_ROUTE_DISCOVERY_DEBOUNCE_MS,
    intervalMs: BSC_INTERNAL_AGGREGATOR_ROUTE_DISCOVERY_INTERVAL_MS,
    refresh: async (current, requestKey) => {
      const runtime = await preloadBscInternalAggregatorRouteDiscoveryRuntime();
      return runtime.refreshBscInternalAggregatorBestRoute({
        context: current.quote,
        match: current.match,
        requestKey,
      });
    },
    onRouteChanged: input.onRouteChanged,
  });
}
