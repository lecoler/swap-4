import { useCallback, useEffect, useRef, useState } from 'preact/hooks';

interface ResourceOptions<T> {
  key: unknown;
  enabled: boolean;
  load: () => Promise<T>;
  retryDelayMs?: number;
  retryOnOnline?: boolean;
}

/** Loading lifecycle only: callers decide what to display and whether retry is allowed. */
export function useAsyncResource<T>(options: ResourceOptions<T>) {
  const latest = useRef(options);
  latest.current = options;
  const [result, setResult] = useState<{ key: unknown; value?: T; failed: boolean; }>();
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((current) => current + 1), []);
  const current = result?.key === options.key ? result : undefined;

  useEffect(() => {
    if (!options.enabled) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const { key, load, retryDelayMs } = latest.current;
    async function run(canRetry: boolean) {
      try {
        const value = await load();
        if (active) setResult({ key, value, failed: false });
      } catch {
        if (!active) return;
        setResult({ key, failed: true });
        if (canRetry && retryDelayMs !== undefined) timer = setTimeout(() => { void run(false); }, retryDelayMs);
      }
    }
    void run(true);
    return () => { active = false; clearTimeout(timer); };
  }, [options.enabled, options.key, options.load, attempt]);

  useEffect(() => {
    if (!options.enabled || !options.retryOnOnline || !current?.failed) return;
    window.addEventListener('online', retry);
    return () => window.removeEventListener('online', retry);
  }, [options.enabled, options.retryOnOnline, current?.failed, retry]);

  return {
    value: current?.value,
    status: !options.enabled ? 'idle' as const
      : current?.failed ? 'error' as const
        : current ? 'ready' as const : 'loading' as const,
    retry,
  };
}
