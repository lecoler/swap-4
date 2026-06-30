import { useCallback, useEffect, useState } from 'preact/hooks';
import { getEnv } from '../../config/env';
import {
  fetchGeckoKlineData,
  findGeckoPoolForPair,
  type KlinePoint,
  type KlinePool,
  type KlineTokenRef,
  type KlineWindow,
} from './kline';

const env = getEnv();

export type KlineDataStatus = 'idle' | 'loading' | 'ready' | 'empty' | 'not-found' | 'error';

export interface UseKlineDataInput {
  enabled: boolean;
  chainId: number;
  window: KlineWindow;
  tokenBase?: KlineTokenRef;
  tokenQuote?: KlineTokenRef;
}

export interface UseKlineDataResult {
  data: KlinePoint[];
  pool?: KlinePool;
  loading: boolean;
  status: KlineDataStatus;
  error: string;
  refetch: () => void;
}

function isAbortError(reason: unknown): boolean {
  return reason instanceof Error && reason.name === 'AbortError';
}

export function useKlineData(input: UseKlineDataInput): UseKlineDataResult {
  const [data, setData] = useState<KlinePoint[]>([]);
  const [pool, setPool] = useState<KlinePool>();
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
      const geckoPool = await findGeckoPoolForPair(input.chainId, input.tokenBase, input.tokenQuote, {
        signal: controller.signal,
        baseUrl: env.geckoTerminalBaseUrl,
      });
      if (controller.signal.aborted) return;
      if (!geckoPool) {
        setStatus('not-found');
        return;
      }

      const geckoData = await fetchGeckoKlineData(input.chainId, geckoPool.address, input.window, {
        signal: controller.signal,
        baseUrl: env.geckoTerminalBaseUrl,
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
  }, [
    input.enabled,
    input.chainId,
    input.tokenBase?.address,
    input.tokenQuote?.address,
    input.window.apiValue,
    refetchKey,
  ]);

  return { data, pool, loading, status, error, refetch };
}
