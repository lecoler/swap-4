import { useKlineRequest } from '../../../../shared/market/use-kline-request';
import type { KlineDataStatus, KlinePoint, KlineWindow } from '../../../../shared/market/kline';
import { findSolanaGeckoPoolForToken, fetchSolanaGeckoKlineData, type SolanaKlinePool, type SolanaKlineTokenRef } from './kline';
export type { KlineDataStatus } from '../../../../shared/market/kline';

export interface UseSolanaKlineDataInput {
  enabled: boolean;
  window: KlineWindow;
  token?: SolanaKlineTokenRef;
}

export interface UseSolanaKlineDataResult {
  data: KlinePoint[];
  pool?: SolanaKlinePool;
  loading: boolean;
  status: KlineDataStatus;
  error: string;
  refetch: () => void;
}

export function useSolanaKlineData(input: UseSolanaKlineDataInput): UseSolanaKlineDataResult {
  return useKlineRequest({
    enabled: input.enabled,
    requestKey: JSON.stringify([input.token?.mint, input.window.apiValue]),
    findPool: (signal) => findSolanaGeckoPoolForToken(input.token, { signal }),
    loadCandles: (pool: SolanaKlinePool, signal) => fetchSolanaGeckoKlineData(pool.address, input.window, { signal, chartToken: pool.chartToken }),
  });
}
