import { useEffect, useRef } from 'preact/hooks';
import type { QuoteRequestContext } from '../../../domains/quotes/quote-source';
import { globalRefreshScheduler } from '../../../../../shared/scheduler/global-refresh-scheduler';
import type { SwapMode } from '../orchestration/swap-mode-orchestrator';

export const ROUTEFI_ROUTE_DISCOVERY_DEBOUNCE_MS = 100;
export const ROUTEFI_ROUTE_DISCOVERY_INTERVAL_MS = 30_000;

export interface RouteFiRouteDiscoveryEffectInput {
  enabled: boolean;
  activeSwapMode: SwapMode;
  currentQuoteKey: string;
  pollingQuoteContext?: QuoteRequestContext;
  quotePollingSubmitting: boolean;
  onRouteChanged: () => void;
}

let runtimePromise: Promise<typeof import('./routefi-route-discovery-runtime')> | undefined;

export function preloadRouteFiRouteDiscoveryRuntime() {
  runtimePromise ??= import('./routefi-route-discovery-runtime').catch((error) => {
    runtimePromise = undefined;
    throw error;
  });
  return runtimePromise;
}

export function useRouteFiRouteDiscoveryEffect(input: RouteFiRouteDiscoveryEffectInput): void {
  const latestInputRef = useRef(input);
  const handleRef = useRef<ReturnType<typeof globalRefreshScheduler.register> | null>(null);
  latestInputRef.current = input;
  const enabled = input.enabled
    && input.activeSwapMode === 'routefi'
    && Boolean(input.currentQuoteKey && input.pollingQuoteContext);

  useEffect(() => {
    if (!enabled) {
      handleRef.current = null;
      return undefined;
    }
    const requestKey = input.currentQuoteKey;
    let stopped = false;
    const run = async () => {
      const latest = latestInputRef.current;
      if (
        stopped
        || !latest.enabled
        || latest.activeSwapMode !== 'routefi'
        || latest.quotePollingSubmitting
        || !latest.currentQuoteKey
        || !latest.pollingQuoteContext
        || latest.currentQuoteKey !== requestKey
      ) return;
      try {
        const runtime = await preloadRouteFiRouteDiscoveryRuntime();
        if (stopped) return;
        const shouldRefresh = await runtime.refreshRouteFiBestRoute({
          context: latest.pollingQuoteContext,
          requestKey: latest.currentQuoteKey,
        });
        if (stopped) return;
        if (shouldRefresh) latestInputRef.current.onRouteChanged();
      } catch {
        // 路径发现是后台增强；失败时保留现有 Route，等待下一次金额或周期事件。
      }
    };
    const handle = globalRefreshScheduler.register({
      id: `routefi-route-discovery:${requestKey}`,
      intervalMs: ROUTEFI_ROUTE_DISCOVERY_INTERVAL_MS,
      run,
      enabled: () => {
        const latest = latestInputRef.current;
        return latest.enabled
          && latest.activeSwapMode === 'routefi'
          && !latest.quotePollingSubmitting
          && Boolean(latest.currentQuoteKey && latest.pollingQuoteContext)
          && latest.currentQuoteKey === requestKey;
      },
      visibleOnly: true,
      runImmediately: false,
      skipIfInFlight: true,
      dependencyKey: () => latestInputRef.current.currentQuoteKey,
    });
    handleRef.current = handle;
    return () => {
      stopped = true;
      if (handleRef.current === handle) handleRef.current = null;
      handle.unregister();
    };
  }, [enabled, input.currentQuoteKey]);

  useEffect(() => {
    if (!enabled) return undefined;
    const requestKey = input.currentQuoteKey;
    const timeout = window.setTimeout(() => {
      const latest = latestInputRef.current;
      if (
        latest.currentQuoteKey !== requestKey
        || latest.quotePollingSubmitting
      ) return;
      handleRef.current?.runNow();
    }, ROUTEFI_ROUTE_DISCOVERY_DEBOUNCE_MS);
    return () => window.clearTimeout(timeout);
  }, [enabled, input.currentQuoteKey]);
}

export function RouteFiRouteDiscoveryEffectHost(input: RouteFiRouteDiscoveryEffectInput) {
  useRouteFiRouteDiscoveryEffect(input);
  return null;
}
