import { useEffect, useRef, useState } from 'preact/hooks';
import { createLazyModuleLoader } from '../async/lazy-module';
import { useFirstScreenIdleReady } from '../hooks/use-first-screen-idle-ready';
import { t } from '../i18n';
import type { ActiveStaticTokenRankingItem } from '../static-data';

const loadRankingFeature = /* @__PURE__ */ createLazyModuleLoader(() => import('./token-ranking-feature'));
export const loadTokenRankingPanel = () => loadRankingFeature().then((module) => module.TokenRankingPanel);
const EMPTY_ITEMS: ActiveStaticTokenRankingItem[] = [];

interface RankingState {
  key: string;
  items: ActiveStaticTokenRankingItem[];
  loading: boolean;
  error: string;
}

export function useTokenRankingContent(
  chainId: number,
  tokenKey: string,
  visible: boolean,
  primaryReady: boolean,
  criticalWindowActive = false,
  refreshDelayMs = 1_600,
) {
  const key = `${chainId}:${tokenKey}`;
  const [state, setState] = useState<RankingState>({ key, items: EMPTY_ITEMS, loading: true, error: '' });
  const [retry, setRetry] = useState(0);
  const handledRetry = useRef(0);
  const freshRevision = useRef(0);
  const pendingRefresh = useRef<AbortController>();
  // Read existing data at the first eligible idle slot; network refresh keeps its longer delay.
  const cacheReady = useFirstScreenIdleReady(visible && primaryReady && !criticalWindowActive, 0);
  const backgroundReady = useFirstScreenIdleReady(visible && primaryReady && !criticalWindowActive, refreshDelayMs);
  const runtimeReady = (cacheReady && !criticalWindowActive) || retry > 0;

  useEffect(() => {
    if (!visible || !runtimeReady) return;
    const controller = new AbortController();
    const revision = freshRevision.current;
    void loadRankingFeature()
      .then((runtime) => runtime.loadCachedActiveTokenRankings({
        chainId, visibleTokenAddresses: new Set(tokenKey ? tokenKey.split('|') : []), signal: controller.signal,
      }))
      .then((items) => {
        // A late cache read must never overwrite a network response, including an empty list.
        if (!controller.signal.aborted && revision === freshRevision.current && items.length > 0) {
          setState((current) => current.key === key && current.items.length > 0
            ? current
            : { key, items, loading: Boolean(pendingRefresh.current && !pendingRefresh.current.signal.aborted), error: current.key === key ? current.error : '' });
        }
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [chainId, key, tokenKey, visible, runtimeReady]);

  useEffect(() => {
    const refreshPayload = retry > handledRetry.current;
    if (!visible || ((!backgroundReady || criticalWindowActive) && !refreshPayload)) return;
    if (refreshPayload) handledRetry.current = retry;
    const controller = new AbortController();
    pendingRefresh.current = controller;
    const refresh = () => {
      setState((current) => ({ key, items: current.key === key ? current.items : EMPTY_ITEMS, loading: true, error: '' }));
      void loadRankingFeature()
        .then((runtime) => runtime.loadActiveTokenRankings({
          chainId, visibleTokenAddresses: new Set(tokenKey ? tokenKey.split('|') : []),
          signal: controller.signal, refreshPayload,
        }))
        .then((items) => {
          if (controller.signal.aborted) return;
          pendingRefresh.current = undefined;
          freshRevision.current += 1;
          setState({ key, items, loading: false, error: '' });
        })
        .catch(() => {
          if (controller.signal.aborted) return;
          pendingRefresh.current = undefined;
          setState((current) => ({ key, items: current.key === key ? current.items : EMPTY_ITEMS, loading: false, error: t('Failed to load token rankings') }));
        });
    };
    refresh();
    return () => controller.abort();
  }, [backgroundReady, chainId, criticalWindowActive, key, retry, tokenKey, visible]);

  const current = state.key === key ? state : { items: EMPTY_ITEMS, loading: true, error: '' };
  return [current.items, current.loading, current.error, () => setRetry((value) => value + 1), runtimeReady] as const;
}
