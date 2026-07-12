import { resolveStaticDataUrl } from './url';
import type { ActiveStaticBanner, BannersPayload } from './types';

export function selectActiveBanners(
  payload: BannersPayload,
  options: { now: Date; baseUrl: string; origin?: string },
): ActiveStaticBanner[] {
  const now = options.now.getTime();
  return payload.banners
    .filter((banner) => banner.visible && (!banner.expiresAt || Date.parse(banner.expiresAt) > now))
    .map((banner) => ({ ...banner, imageUrl: resolveStaticDataUrl(options.baseUrl, banner.imageUrl, options.origin) }));
}
