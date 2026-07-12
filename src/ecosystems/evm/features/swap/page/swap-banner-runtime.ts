import {
  getDefaultStaticBannerClient,
  getStaticDataBaseUrl,
  selectActiveBanners,
  type ActiveStaticBanner,
} from '../../../../../shared/static-data';

export async function loadActiveSwapBanner(signal?: AbortSignal): Promise<ActiveStaticBanner | undefined> {
  const baseUrl = getStaticDataBaseUrl();
  if (baseUrl === undefined) return undefined;
  const result = await getDefaultStaticBannerClient().getBanners({ signal });
  return selectActiveBanners(result.data, {
    now: new Date(),
    baseUrl,
  })[0];
}
