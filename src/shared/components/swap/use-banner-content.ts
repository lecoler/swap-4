import { useEffect, useRef, useState } from 'preact/hooks';
import { createLazyModuleLoader } from '../../async/lazy-module';
import { t } from '../../i18n';
import type { ActiveStaticBanner } from '../../static-data';

const loadBannerFeature = /* @__PURE__ */ createLazyModuleLoader(() => import('./banner-feature'));
export const loadSwapBanner = () => loadBannerFeature().then((module) => module.SwapBanner);

export function useBannerContent(cacheKey: string | number, cacheReady: boolean, bannerAutoLoadReady: boolean) {
  const [activeBanners, setActiveBanners] = useState<ActiveStaticBanner[]>();
  const [bannerLoading, setBannerLoading] = useState(true);
  const [bannerError, setBannerError] = useState('');
  const [bannerRetry, setBannerRetry] = useState(0);
  const activeBannersRef = useRef<ActiveStaticBanner[]>();
  const bannerAutoLoadedRef = useRef(false);
  const handledBannerRetryRef = useRef(0);

  useEffect(() => {
    if (!cacheReady) return undefined;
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
  }, [cacheKey, cacheReady]);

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

  return [activeBanners, bannerLoading, bannerError, () => setBannerRetry((current) => current + 1)] as const;
}
