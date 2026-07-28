import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { t } from '../../i18n';
import type { ActiveStaticBanner } from '../../static-data';
import { SwapBannerPlaceholder } from './SwapBannerPlaceholder';

const BANNER_ROTATION_INTERVAL_MS = 5_000;

interface SwapBannerProps {
  loading: boolean;
  banners?: readonly ActiveStaticBanner[];
  error?: string;
  onRetry?: () => void;
  onSettled?: () => void;
}

export function SwapBanner({ loading, banners, error, onRetry, onSettled }: SwapBannerProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [failedImages, setFailedImages] = useState<ReadonlySet<string>>(() => new Set());
  const settledRef = useRef(false);
  const bannerSignature = banners?.map((banner) => banner.imageUrl).join('|') ?? '';
  const availableBanners = useMemo(
    () => (banners ?? []).filter((banner) => !failedImages.has(banner.imageUrl)),
    [banners, failedImages],
  );
  const banner = availableBanners[activeIndex % Math.max(availableBanners.length, 1)];

  const markSettled = () => {
    if (settledRef.current) return;
    settledRef.current = true;
    onSettled?.();
  };

  useEffect(() => {
    setActiveIndex(0);
    setFailedImages(new Set());
    settledRef.current = false;
  }, [bannerSignature]);

  useEffect(() => {
    if (loading || availableBanners.length > 0) return;
    markSettled();
  }, [availableBanners.length, loading, onSettled]);

  useEffect(() => {
    if (loading || availableBanners.length < 2) return undefined;
    const interval = window.setInterval(() => {
      setActiveIndex((current) => (current + 1) % availableBanners.length);
    }, BANNER_ROTATION_INTERVAL_MS);
    return () => window.clearInterval(interval);
  }, [availableBanners.length, loading]);

  if (loading) return <SwapBannerPlaceholder />;
  if (error && availableBanners.length === 0) {
    return (
      <section class="swap-banner-error" role="status">
        <span>{error}</span>
        {onRetry ? <button class="button secondary" type="button" onClick={onRetry}>{t('Retry')}</button> : null}
      </section>
    );
  }
  if (!banner) return <div class="swap-banner-empty" aria-hidden="true" />;

  const image = (
    <img
      class="swap-banner-image"
      src={banner.imageUrl}
      alt={t('Promotion banner')}
      decoding="async"
      loading="eager"
      fetchPriority="high"
      width="430"
      height="120"
      onError={() => {
        setFailedImages((current) => new Set(current).add(banner.imageUrl));
        setActiveIndex(0);
      }}
      onLoad={markSettled}
    />
  );

  const external = banner.linkUrl && !banner.linkUrl.startsWith('/');
  const slide = banner.linkUrl ? (
    <a
      class="swap-banner"
      href={banner.linkUrl}
      aria-label={t('Open promotion')}
      {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
    >
      {image}
    </a>
  ) : (
    <div class="swap-banner">{image}</div>
  );

  return (
    <section class="swap-banner-carousel">
      {slide}
      {availableBanners.length > 1 ? (
        <div class="swap-banner-pagination" role="group" aria-label={t('Promotion banner')}>
          {availableBanners.map((item, index) => (
            <button
              key={item.imageUrl}
              class={`swap-banner-dot${item.imageUrl === banner.imageUrl ? ' is-active' : ''}`}
              type="button"
              aria-label={`${t('Promotion banner')} ${index + 1}`}
              aria-current={item.imageUrl === banner.imageUrl ? 'true' : undefined}
              onClick={() => setActiveIndex(index)}
            />
          ))}
        </div>
      ) : null}
    </section>
  );
}
