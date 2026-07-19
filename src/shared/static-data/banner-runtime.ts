import { getDefaultStaticDataClient } from './client';
import { getStaticDataBaseUrl } from './config';
import { selectActiveBanners } from './selectors';
import type { ActiveStaticBanner } from './types';

async function loadBanner(input: { signal?: AbortSignal; revalidate: boolean }): Promise<ActiveStaticBanner | undefined> {
  const baseUrl = getStaticDataBaseUrl();
  if (!baseUrl) return undefined;
  const result = await getDefaultStaticDataClient().getBanners(input);
  if (result.source === 'unavailable') throw new Error('Static banner data is unavailable');
  return selectActiveBanners(result.data, { now: new Date(), baseUrl })[0];
}

export function loadCachedActiveStaticBanner(signal?: AbortSignal): Promise<ActiveStaticBanner | undefined> {
  return loadBanner({ signal, revalidate: false });
}

export function loadActiveStaticBanner(signal?: AbortSignal): Promise<ActiveStaticBanner | undefined> {
  return loadBanner({ signal, revalidate: true });
}
