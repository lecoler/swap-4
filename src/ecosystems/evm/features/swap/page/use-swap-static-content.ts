import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Token } from '../../../domains/routefi/types';
import { t } from '../../../../../shared/i18n';
import { useFirstScreenIdleReady } from '../../../../../shared/hooks/use-first-screen-idle-ready';
import { requestDelayedRefreshIdleCallback } from '../../../../../shared/scheduler/global-refresh-scheduler';
import { ANNOUNCEMENT_IDLE_MIN_DELAY_MS } from '../../../../../shared/scheduler/idle-timing';
import type {
  ActiveStaticBanner,
  ActiveStaticTokenRankingItem,
} from '../../../../../shared/static-data';

type BannerFeature = typeof import('../../../../../shared/components/swap/banner-feature');
type TokenRankingFeature = typeof import('../../../../../shared/token-ranking/token-ranking-feature');

let bannerFeaturePromise: Promise<BannerFeature> | undefined;
let tokenRankingFeaturePromise: Promise<TokenRankingFeature> | undefined;

function loadBannerFeature(): Promise<BannerFeature> {
  bannerFeaturePromise ??= import('../../../../../shared/components/swap/banner-feature').catch((error) => {
    bannerFeaturePromise = undefined;
    throw error;
  });
  return bannerFeaturePromise;
}

function loadTokenRankingFeature(): Promise<TokenRankingFeature> {
  tokenRankingFeaturePromise ??= import('../../../../../shared/token-ranking/token-ranking-feature').catch((error) => {
    tokenRankingFeaturePromise = undefined;
    throw error;
  });
  return tokenRankingFeaturePromise;
}

export const loadSwapBanner = () => loadBannerFeature().then((module) => module.SwapBanner);
export const loadTokenRankingPanel = () => loadTokenRankingFeature().then((module) => module.TokenRankingPanel);

export function useSwapStaticContent(
  chainId: number,
  tokens: Token[],
  primaryStaticContentReady: boolean,
  quoteCriticalWindowActive: boolean,
  rankingVisible: boolean,
) {
  const [activeBanners, setActiveBanners] = useState<ActiveStaticBanner[]>();
  const [bannerLoading, setBannerLoading] = useState(true);
  const [bannerError, setBannerError] = useState('');
  const [bannerRetry, setBannerRetry] = useState(0);
  const activeBannersRef = useRef<ActiveStaticBanner[]>();
  const bannerAutoLoadedRef = useRef(false);
  const handledBannerRetryRef = useRef(0);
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

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setBannerLoading(true);
    setBannerError('');
    void loadBannerFeature()
      .then((runtime) => runtime.loadCachedActiveStaticBanner(controller.signal))
      .then((banners) => {
        if (!active) return;
        activeBannersRef.current = banners;
        setActiveBanners(banners);
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setBannerLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [chainId]);

  useEffect(() => {
    const autoLoadRequested = bannerAutoLoadReady && !bannerAutoLoadedRef.current;
    const retryRequested = bannerRetry > handledBannerRetryRef.current;
    if (!autoLoadRequested && !retryRequested) return undefined;
    if (autoLoadRequested) bannerAutoLoadedRef.current = true;
    if (retryRequested) handledBannerRetryRef.current = bannerRetry;

    let active = true;
    if (!activeBannersRef.current?.length) setBannerLoading(true);
    setBannerError('');
    void loadBannerFeature()
      .then((runtime) => runtime.loadActiveStaticBanner({ refreshPayload: retryRequested }))
      .then((banners) => {
        if (!active) return;
        activeBannersRef.current = banners;
        setActiveBanners(banners);
      })
      .catch(() => {
        if (active && !activeBannersRef.current?.length) setBannerError(t('Failed to load banner'));
      })
      .finally(() => {
        if (active) setBannerLoading(false);
      });
    return () => {
      active = false;
    };
  }, [bannerAutoLoadReady, bannerRetry]);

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
    () => setBannerRetry((current) => current + 1),
    rankingItems,
    rankingLoading,
    rankingError,
    () => setRankingRetry((current) => current + 1),
    tokenRankingRuntimeReady,
  ] as const;
}
