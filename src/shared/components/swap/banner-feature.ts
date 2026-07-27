import {
  loadActiveStaticBanner as requestActiveStaticBanner,
  loadCachedActiveStaticBanner,
} from '../../static-data/banner-runtime';
import type { ActiveStaticBanner } from '../../static-data/types';

export { SwapBanner } from './SwapBanner';
export { loadCachedActiveStaticBanner };

let activeBannerRequest: Promise<ActiveStaticBanner | undefined> | undefined;

function requestSharedActiveBanner(forceManifest = false): Promise<ActiveStaticBanner | undefined> {
  if (activeBannerRequest) return activeBannerRequest;
  const request = requestActiveStaticBanner({ forceManifest }).finally(() => {
    if (activeBannerRequest === request) activeBannerRequest = undefined;
  });
  activeBannerRequest = request;
  return activeBannerRequest;
}

export function preloadActiveStaticBanner(): Promise<ActiveStaticBanner | undefined> {
  return requestSharedActiveBanner();
}

export function loadActiveStaticBanner(options: {
  forceManifest?: boolean;
} = {}): Promise<ActiveStaticBanner | undefined> {
  return requestSharedActiveBanner(options.forceManifest);
}
