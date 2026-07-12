import { resolveStaticDataUrl } from './url';
import type {
  ActiveStaticBanner,
  ActiveStaticTokenRankingItem,
  BannersPayload,
  TokenRankingPayload,
} from './types';

export function selectActiveBanners(
  payload: BannersPayload,
  options: { now: Date; baseUrl: string; origin?: string },
): ActiveStaticBanner[] {
  const now = options.now.getTime();
  return payload.banners
    .filter((banner) => banner.visible && (!banner.expiresAt || Date.parse(banner.expiresAt) > now))
    .map((banner) => ({ ...banner, imageUrl: resolveStaticDataUrl(options.baseUrl, banner.imageUrl, options.origin) }));
}

export function selectVisibleTokenRankings(
  payload: TokenRankingPayload,
  options: { visibleTokenAddresses: ReadonlySet<string>; baseUrl: string; origin?: string },
): ActiveStaticTokenRankingItem[] {
  const normalize = payload.chainId > 0 ? (value: string) => value.toLowerCase() : (value: string) => value;
  const visibleAddresses = new Set([...options.visibleTokenAddresses].map(normalize));
  return payload.items
    .filter((item) => item.visible && visibleAddresses.has(normalize(item.address)))
    .map((item) => ({
      ...item,
      logoUrl: resolveStaticDataUrl(options.baseUrl, item.logoUrl, options.origin),
    }));
}
