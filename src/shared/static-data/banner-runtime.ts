import { getDefaultStaticDataClient } from './client';
import { getStaticDataBaseUrl } from './config';
import { selectActiveBanners } from './selectors';
import type { ActiveStaticBanner } from './types';

export async function loadActiveStaticBanner(signal?: AbortSignal): Promise<ActiveStaticBanner | undefined> {
  const baseUrl = getStaticDataBaseUrl();
  if (!baseUrl) return undefined;
  const result = await getDefaultStaticDataClient().getBanners({ signal });
  return selectActiveBanners(result.data, { now: new Date(), baseUrl })[0];
}
