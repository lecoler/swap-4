import { useEffect, useRef } from 'preact/hooks';
import { globalRefreshScheduler } from '../../../../../shared/scheduler/global-refresh-scheduler';

interface BestRouteDiscoveryEffectInput<TContext> {
  idPrefix: string;
  currentQuoteKey: string;
  context?: TContext;
  enabled: boolean;
  submitting: boolean;
  debounceMs: number;
  intervalMs: number;
  refresh: (context: TContext, requestKey: string) => Promise<boolean>;
  onRouteChanged: (requestKey: string) => void;
}

export function useBestRouteDiscoveryEffect<TContext>(
  input: BestRouteDiscoveryEffectInput<TContext>,
): void {
  const latestInputRef = useRef(input);
  const handleRef = useRef<ReturnType<typeof globalRefreshScheduler.register> | null>(null);
  latestInputRef.current = input;
  const enabled = input.enabled && Boolean(input.currentQuoteKey && input.context);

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
        || latest.submitting
        || latest.currentQuoteKey !== requestKey
        || !latest.context
      ) return;
      try {
        const shouldApply = await latest.refresh(latest.context, requestKey);
        if (
          stopped
          || !shouldApply
          || latestInputRef.current.currentQuoteKey !== requestKey
        ) return;
        latestInputRef.current.onRouteChanged(requestKey);
      } catch {
        // 路径发现是后台增强；失败时保留当前可执行 Route。
      }
    };
    const handle = globalRefreshScheduler.register({
      id: `${input.idPrefix}:${requestKey}`,
      intervalMs: input.intervalMs,
      run,
      enabled: () => {
        const latest = latestInputRef.current;
        return latest.enabled
          && !latest.submitting
          && latest.currentQuoteKey === requestKey
          && Boolean(latest.context);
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
        || latest.submitting
      ) return;
      handleRef.current?.runNow();
    }, input.debounceMs);
    return () => window.clearTimeout(timeout);
  }, [enabled, input.currentQuoteKey]);
}
