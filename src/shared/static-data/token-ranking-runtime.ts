import { getStaticDataBaseUrl } from './config';
import { getDefaultStaticDataClient } from './client';
import { selectVisibleTokenRankings } from './selectors';
import type { ActiveStaticTokenRankingItem } from './types';

export async function loadActiveTokenRankings(input: {
  chainId: number;
  visibleTokenAddresses: ReadonlySet<string>;
  signal?: AbortSignal;
}): Promise<ActiveStaticTokenRankingItem[]> {
  const baseUrl = getStaticDataBaseUrl();
  if (!baseUrl) return [];
  const result = await getDefaultStaticDataClient().getTokenRanking(input.chainId, { signal: input.signal });
  return selectVisibleTokenRankings(result.data, {
    visibleTokenAddresses: input.visibleTokenAddresses,
    baseUrl,
  });
}
