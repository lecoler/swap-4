import { useCallback, useEffect, useState } from 'preact/hooks';
import type { KlineDataStatus, KlinePoint, KlineWindow } from '../../../../shared/market/kline';
import {
  fetchSolanaGeckoKlineData,
  findSolanaGeckoPoolForPair,
  type SolanaKlinePool,
  type SolanaKlineTokenRef,
} from './kline';

export interface UseSolanaKlineDataInput {
  enabled: boolean;
  window: KlineWindow;
  tokenBase?: SolanaKlineTokenRef;
  tokenQuote?: SolanaKlineTokenRef;
}

export interface UseSolanaKlineDataResult {
  data: KlinePoint[];
  pool?: SolanaKlinePool;
  loading: boolean;
  status: KlineDataStatus;
  error: string;
  refetch: () => void;
}

function geckoBaseUrl(): string {
  return import.meta.env.VITE_GECKO_API_BASE_URL?.replace(/\/$/, '') || 'https://api.geckoterminal.com/api/v2';
}

function isAbortError(reason: unknown): boolean {
  return reason instanceof Error && reason.name === 'AbortError';
}

export function useSolanaKlineData(input: UseSolanaKlineDataInput): UseSolanaKlineDataResult {
  const [data, setData] = useState<KlinePoint[]>([]);
  const [pool, setPool] = useState<SolanaKlinePool>();
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<KlineDataStatus>('idle');
  const [error, setError] = useState('');
  const [refetchKey, setRefetchKey] = useState(0);

  const refetch = useCallback(() => {
    setRefetchKey((current) => current + 1);
  }, []);

  useEffect(() => {
    if (!input.enabled) {
      setData([]);
      setPool(undefined);
      setLoading(false);
      setStatus('idle');
      setError('');
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setStatus('loading');
    setError('');
    setData([]);
    setPool(undefined);

    async function load() {
      const geckoPool = await findSolanaGeckoPoolForPair(input.tokenBase, input.tokenQuote, {
        signal: controller.signal,
        baseUrl: geckoBaseUrl(),
      });
      if (controller.signal.aborted) return;
      if (!geckoPool) {
        setStatus('not-found');
        return;
      }

      const geckoData = await fetchSolanaGeckoKlineData(geckoPool.address, input.window, {
        signal: controller.signal,
        baseUrl: geckoBaseUrl(),
        chartToken: geckoPool.chartToken,
      });
      if (controller.signal.aborted) return;
      setPool(geckoPool);
      setData(geckoData);
      setStatus(geckoData.length ? 'ready' : 'empty');
    }

    load()
      .catch((reason) => {
        if (!isAbortError(reason) && !controller.signal.aborted) {
          setStatus('error');
          setError(reason instanceof Error ? reason.message : 'KLINE_UNAVAILABLE');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [input.enabled, input.tokenBase?.mint, input.tokenQuote?.mint, input.window.apiValue, refetchKey]);

  return { data, pool, loading, status, error, refetch };
}
