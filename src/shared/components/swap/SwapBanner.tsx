import { useEffect, useState } from 'preact/hooks';
import { memo } from 'preact/compat';
import { t } from '../../i18n';
import type { ActiveStaticBanner } from '../../static-data';

interface SwapBannerProps {
  loading: boolean;
  banner?: ActiveStaticBanner;
}

export function SwapBannerPlaceholder() {
  return (
    <section class="swap-banner-placeholder" aria-hidden="true">
      <div class="swap-banner-blur" />
      <div class="swap-banner-sheen" />
      <div class="swap-banner-skeleton-copy">
        <span class="swap-banner-skeleton-line swap-banner-skeleton-line-primary" />
        <span class="swap-banner-skeleton-line swap-banner-skeleton-line-secondary" />
      </div>
      <span class="swap-banner-skeleton-chip" />
    </section>
  );
}

function SwapBannerView({ loading, banner }: SwapBannerProps) {
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => setImageFailed(false), [banner?.imageUrl]);

  if (loading) return <SwapBannerPlaceholder />;
  if (!banner || imageFailed) return null;

  const image = (
    <img
      class="swap-banner-image"
      src={banner.imageUrl}
      alt={t('Promotion banner')}
      decoding="async"
      loading="lazy"
      onError={() => setImageFailed(true)}
    />
  );
  if (!banner.linkUrl) return <section class="swap-banner">{image}</section>;

  const external = !banner.linkUrl.startsWith('/');
  return (
    <a
      class="swap-banner"
      href={banner.linkUrl}
      aria-label={t('Open promotion')}
      {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
    >
      {image}
    </a>
  );
}

export const SwapBanner = memo(SwapBannerView);
