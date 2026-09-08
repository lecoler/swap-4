import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import type { KlineDataStatus, KlinePoint } from './kline';

interface KlineRequestInput<TPool> {
  enabled: boolean;
  requestKey: string;
  findPool: (signal: AbortSignal) => Promise<TPool | undefined>;
  loadCandles: (pool: TPool, signal: AbortSignal) => Promise<KlinePoint[]>;
}

function isAbortError(reason: unknown): boolean {
  return reason instanceof Error && reason.name === 'AbortError';
}

export function useKlineRequest<TPool>(input: KlineRequestInput<TPool>) {
  const inputRef = useRef(input);
  inputRef.current = input;
  const [data, setData] = useState<KlinePoint[]>([]);
  const [pool, setPool] = useState<TPool>();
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
    const request = inputRef.current;

    setLoading(true);
    setStatus('loading');
    setError('');
    setData([]);
    setPool(undefined);

    async function load() {
      const geckoPool = await request.findPool(controller.signal);
      if (controller.signal.aborted) return;
      if (!geckoPool) {
        setStatus('not-found');
        return;
      }

      const geckoData = await request.loadCandles(geckoPool, controller.signal);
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
    input.requestKey,
    refetchKey,
  ]);

  return { data, pool, loading, status, error, refetch };
}
