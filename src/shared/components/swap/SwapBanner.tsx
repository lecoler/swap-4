import { useEffect, useState } from 'preact/hooks';
import { memo } from 'preact/compat';
import { t } from '../../i18n';
import type { ActiveStaticBanner } from '../../static-data';
import { SwapBannerPlaceholder } from './SwapBannerPlaceholder';

interface SwapBannerProps {
  loading: boolean;
  banner?: ActiveStaticBanner;
  error?: string;
  onRetry?: () => void;
}

function SwapBannerView({ loading, banner, error, onRetry }: SwapBannerProps) {
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => setImageFailed(false), [banner?.imageUrl]);

  if (loading) return <SwapBannerPlaceholder />;
  if (error && !banner) {
    return (
      <section class="swap-banner-error" role="status">
        <span>{error}</span>
        {onRetry ? <button class="button secondary" type="button" onClick={onRetry}>{t('Retry')}</button> : null}
      </section>
    );
  }
  if (!banner || imageFailed) return null;

  const image = (
    <img
      class="swap-banner-image"
      src={banner.imageUrl}
      alt={t('Promotion banner')}
      decoding="async"
      loading="lazy"
      fetchPriority="low"
      width="430"
      height="120"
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
