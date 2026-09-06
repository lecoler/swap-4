import { getStaticDataBaseUrl } from './config';
import { getDefaultStaticDataClient } from './client';
import { selectVisibleTokenRankings } from './selectors';
import type { ActiveStaticTokenRankingItem } from './types';

interface LoadActiveTokenRankingsInput {
  chainId: number;
  visibleTokenAddresses: ReadonlySet<string>;
  signal?: AbortSignal;
  refreshPayload?: boolean;
}

async function loadTokenRankings(
  input: LoadActiveTokenRankingsInput,
  revalidate: boolean,
): Promise<ActiveStaticTokenRankingItem[]> {
  const baseUrl = getStaticDataBaseUrl();
  if (!baseUrl) return [];
  const result = await getDefaultStaticDataClient().getTokenRanking(input.chainId, {
    signal: input.signal,
    revalidate,
    refreshPayload: input.refreshPayload,
  });
  if (result.source === 'unavailable' || (revalidate && result.source === 'stale')) {
    throw new Error('Static token ranking data is unavailable');
  }
  return selectVisibleTokenRankings(result.data, {
    visibleTokenAddresses: input.visibleTokenAddresses,
    baseUrl,
  });
}

export function loadCachedActiveTokenRankings(
  input: LoadActiveTokenRankingsInput,
): Promise<ActiveStaticTokenRankingItem[]> {
  return loadTokenRankings(input, false);
}

export function loadActiveTokenRankings(
  input: LoadActiveTokenRankingsInput,
): Promise<ActiveStaticTokenRankingItem[]> {
  return loadTokenRankings(input, true);
}
