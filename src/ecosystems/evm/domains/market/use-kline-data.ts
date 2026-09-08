import { useKlineRequest } from '../../../../shared/market/use-kline-request';
import type { KlineDataStatus, KlinePoint, KlineWindow } from '../../../../shared/market/kline';
import { findGeckoPoolForToken, fetchGeckoKlineData, type KlinePool, type KlineTokenRef } from './kline';
export type { KlineDataStatus } from '../../../../shared/market/kline';

export interface UseKlineDataInput {
  enabled: boolean;
  chainId: number;
  window: KlineWindow;
  token?: KlineTokenRef;
}

export interface UseKlineDataResult {
  data: KlinePoint[];
  pool?: KlinePool;
  loading: boolean;
  status: KlineDataStatus;
  error: string;
  refetch: () => void;
}

export function useKlineData(input: UseKlineDataInput): UseKlineDataResult {
  return useKlineRequest({
    enabled: input.enabled,
    requestKey: JSON.stringify([input.chainId, input.token?.address, input.window.apiValue]),
    findPool: (signal) => findGeckoPoolForToken(input.chainId, input.token, { signal }),
    loadCandles: (pool: KlinePool, signal) => fetchGeckoKlineData(input.chainId, pool.address, input.window, { signal, chartToken: pool.chartToken }),
  });
}
