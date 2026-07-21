import {
  loadActiveStaticBanner as requestActiveStaticBanner,
  loadCachedActiveStaticBanner,
} from '../../static-data/banner-runtime';
import type { ActiveStaticBanner } from '../../static-data/types';

export { SwapBanner } from './SwapBanner';
export { loadCachedActiveStaticBanner };

let activeBannerRequest: Promise<ActiveStaticBanner | undefined> | undefined;

function requestSharedActiveBanner(): Promise<ActiveStaticBanner | undefined> {
  if (activeBannerRequest) return activeBannerRequest;
  const request = requestActiveStaticBanner().catch((error) => {
    if (activeBannerRequest === request) activeBannerRequest = undefined;
    throw error;
  });
  activeBannerRequest = request;
  return activeBannerRequest;
}

export function preloadActiveStaticBanner(): Promise<ActiveStaticBanner | undefined> {
  return requestSharedActiveBanner();
}

export function loadActiveStaticBanner(options: { force?: boolean } = {}): Promise<ActiveStaticBanner | undefined> {
  if (options.force) activeBannerRequest = undefined;
  return requestSharedActiveBanner();
}
