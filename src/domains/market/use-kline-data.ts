import { useCallback, useEffect, useState } from 'preact/hooks';
import { getEnv } from '../../config/env';
import type { Token } from '../routefi/types';
import {
  fetchGeckoKlineData,
  fetchKlineData,
  findGeckoPoolForPair,
  type KlinePoint,
  type KlinePool,
  type KlineWindow,
} from './kline';

const env = getEnv();

export interface UseKlineDataInput {
  enabled: boolean;
  chainId: number;
  window: KlineWindow;
  poolAddress?: `0x${string}`;
  routeFiPool?: KlinePool;
  tokenBase?: Token;
  tokenQuote?: Token;
}

export interface UseKlineDataResult {
  data: KlinePoint[];
  pool?: KlinePool;
  loading: boolean;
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
      setError('');
      return;
    }

    const controller = new AbortController();
    const explicitPool = input.routeFiPool ?? (input.poolAddress ? { address: input.poolAddress, source: 'routefi' as const } : undefined);

    setLoading(true);
    setError('');
    setData([]);
    setPool(undefined);

    async function load() {
      if (explicitPool) {
        try {
          // 流动性页已经查到池地址时，优先读取自有 K 线接口，避免再从 Swap 路线里推断池子。
          const routeData = await fetchKlineData(input.chainId, explicitPool.address, input.window, {
            signal: controller.signal,
            baseUrl: env.klineApiBaseUrl,
          });
          if (controller.signal.aborted) return;
          setPool(explicitPool);
          setData(routeData);
          return;
        } catch (reason) {
          if (isAbortError(reason)) return;
          // 自有接口可能缺少该池数据，继续使用 GeckoTerminal 兜底。
        }
      }

      const geckoPool = await findGeckoPoolForPair(input.chainId, input.tokenBase, input.tokenQuote, {
        signal: controller.signal,
        baseUrl: env.geckoTerminalBaseUrl,
      });
      if (controller.signal.aborted) return;
      if (!geckoPool) {
        setPool(undefined);
        setData([]);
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
    }

    load()
      .catch((reason) => {
        if (!isAbortError(reason) && !controller.signal.aborted) setError('KLINE_UNAVAILABLE');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [
    input.enabled,
    input.chainId,
    input.poolAddress,
    input.routeFiPool?.address,
    input.routeFiPool?.source,
    input.routeFiPool?.chartToken,
    input.tokenBase?.address,
    input.tokenQuote?.address,
    input.window.apiValue,
    refetchKey,
  ]);

  return { data, pool, loading, error, refetch };
}
