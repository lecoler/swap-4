import { getDefaultStaticDataClient } from './client';
import { getStaticDataBaseUrl } from './config';
import { selectActiveBanners } from './selectors';
import type { ActiveStaticBanner } from './types';

interface LoadBannerInput {
  signal?: AbortSignal;
  revalidate: boolean;
  refreshPayload?: boolean;
}

async function loadBanner(input: LoadBannerInput): Promise<ActiveStaticBanner | undefined> {
  const baseUrl = getStaticDataBaseUrl();
  if (!baseUrl) return undefined;
  const result = await getDefaultStaticDataClient().getBanners(input);
  if (result.source === 'unavailable') throw new Error('Static banner data is unavailable');
  return selectActiveBanners(result.data, { now: new Date(), baseUrl })[0];
}

export function loadCachedActiveStaticBanner(signal?: AbortSignal): Promise<ActiveStaticBanner | undefined> {
  return loadBanner({ signal, revalidate: false });
}

export function loadActiveStaticBanner(options: {
  signal?: AbortSignal;
  refreshPayload?: boolean;
} = {}): Promise<ActiveStaticBanner | undefined> {
  return loadBanner({ ...options, revalidate: true });
}
