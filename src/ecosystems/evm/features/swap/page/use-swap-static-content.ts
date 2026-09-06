import { useBannerContent } from '../../../../../shared/components/swap/use-banner-content';
export { loadSwapBanner } from '../../../../../shared/components/swap/use-banner-content';
import { createLazyModuleLoader } from '../../../../../shared/async/lazy-module';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Token } from '../../../domains/routefi/types';
import { t } from '../../../../../shared/i18n';
import { useFirstScreenIdleReady } from '../../../../../shared/hooks/use-first-screen-idle-ready';
import { requestDelayedRefreshIdleCallback } from '../../../../../shared/scheduler/global-refresh-scheduler';
import { ANNOUNCEMENT_IDLE_MIN_DELAY_MS } from '../../../../../shared/scheduler/idle-timing';
import type {
  ActiveStaticTokenRankingItem,
} from '../../../../../shared/static-data';

type TokenRankingFeature = typeof import('../../../../../shared/token-ranking/token-ranking-feature');

const loadTokenRankingFeature = /* @__PURE__ */ createLazyModuleLoader((): Promise<TokenRankingFeature> => import('../../../../../shared/token-ranking/token-ranking-feature'));

export const loadTokenRankingPanel = () => loadTokenRankingFeature().then((module) => module.TokenRankingPanel);

export function useSwapStaticContent(
  chainId: number,
  tokens: Token[],
  primaryStaticContentReady: boolean,
  quoteCriticalWindowActive: boolean,
  rankingVisible: boolean,
) {
  const [rankingItems, setRankingItems] = useState<ActiveStaticTokenRankingItem[]>([]);
  const [rankingLoading, setRankingLoading] = useState(true);
  const [rankingError, setRankingError] = useState('');
  const [rankingRetry, setRankingRetry] = useState(0);
  const handledRankingRetryRef = useRef(0);
  const bannerAutoLoadReady = useFirstScreenIdleReady(
    primaryStaticContentReady,
    ANNOUNCEMENT_IDLE_MIN_DELAY_MS,
  );
  const tokenRankingBackgroundReady = useFirstScreenIdleReady(
    primaryStaticContentReady && rankingVisible && !quoteCriticalWindowActive,
    1_600,
  );
  const tokenRankingRuntimeReady = tokenRankingBackgroundReady || rankingRetry > 0;

  const [activeBanners, bannerLoading, bannerError, retryBanner] = useBannerContent(chainId, true, bannerAutoLoadReady);

  const rankingTokenKey = useMemo(
    () => tokens
      .filter((token) => token.chainId === chainId)
      .map((token) => token.address.toLowerCase())
      .sort()
      .join('|'),
    [chainId, tokens],
  );

  useEffect(() => {
    if (!rankingVisible || !tokenRankingRuntimeReady) return undefined;
    const controller = new AbortController();
    let active = true;
    const refreshPayload = rankingRetry > handledRankingRetryRef.current;
    if (refreshPayload) handledRankingRetryRef.current = rankingRetry;
    const visibleTokenAddresses = new Set(rankingTokenKey.split('|'));
    const runtimePromise = loadTokenRankingFeature();
    setRankingLoading(true);
    setRankingError('');
    void runtimePromise
      .then((runtime) => runtime.loadCachedActiveTokenRankings({
        chainId,
        visibleTokenAddresses,
        signal: controller.signal,
      }))
      .then((items) => {
        if (active && items.length > 0) {
          setRankingItems(items);
          setRankingLoading(false);
        }
      })
      .catch(() => undefined);
    const refreshRanking = () => {
      if (!active) return;
      void runtimePromise
        .then((runtime) => runtime.loadActiveTokenRankings({
          chainId,
          visibleTokenAddresses,
          signal: controller.signal,
          refreshPayload,
        }))
        .then((items) => {
          if (active) setRankingItems(items);
        })
        .catch(() => {
          if (active && !controller.signal.aborted) setRankingError(t('Failed to load token rankings'));
        })
        .finally(() => {
          if (active) setRankingLoading(false);
        });
    };
    const cancelIdleLoad = refreshPayload
      ? (() => {
          refreshRanking();
          return () => undefined;
        })()
      : requestDelayedRefreshIdleCallback(refreshRanking, 1_200, 300, 150, 'swap-token-ranking');
    return () => {
      active = false;
      cancelIdleLoad();
      controller.abort();
    };
  }, [chainId, rankingRetry, rankingTokenKey, rankingVisible, tokenRankingRuntimeReady]);

  return [
    activeBanners,
    bannerLoading,
    bannerError,
    retryBanner,
    rankingItems,
    rankingLoading,
    rankingError,
    () => setRankingRetry((current) => current + 1),
    tokenRankingRuntimeReady,
  ] as const;
}
