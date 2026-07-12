import { useEffect, useState } from 'preact/hooks';
import { t } from '../../../../../shared/i18n';
import type { ActiveStaticBanner } from '../../../../../shared/static-data';
import { SwapBannerPlaceholder } from './SwapBannerPlaceholder';

interface SwapBannerProps {
  loading: boolean;
  banner?: ActiveStaticBanner;
}

export function SwapBanner({ loading, banner }: SwapBannerProps) {
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => setImageFailed(false), [banner?.imageUrl]);

  if (loading) return <SwapBannerPlaceholder />;
  if (!banner || imageFailed) return null;

  const image = (
    <img
      class="swap-banner-image"
      src={banner.imageUrl}
      alt={t('Promotion banner')}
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
