import { getDefaultStaticDataClient } from './client';
import type { AnnouncementsPayload, StaticDataResult } from './types';

export function loadAnnouncements(options?: {
  signal?: AbortSignal;
  revalidate?: boolean;
}): Promise<StaticDataResult<AnnouncementsPayload>> {
  return getDefaultStaticDataClient().getAnnouncements(options);
}
