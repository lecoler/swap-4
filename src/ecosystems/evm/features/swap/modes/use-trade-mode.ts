import { useMemo, useRef } from 'preact/hooks';
import { useAsyncResource } from '../../../../../shared/hooks/use-async-resource';
import type { QuoteSourceId } from '../../../domains/quotes/quote-source';

export function useTradeMode(contextKey: string, currentSource?: QuoteSourceId) {
  const retained = useRef<{ key: string; source?: QuoteSourceId; }>({ key: '' });
  if (retained.current.key !== contextKey) retained.current = { key: contextKey };
  if (currentSource) retained.current.source = currentSource;
  const sourceId = currentSource ?? retained.current.source;
  const load = useMemo(() => async () => {
    if (!sourceId) return {};
    const { getSwapQuoteRegistry } = await import('./quote-registry');
    const source = await getSwapQuoteRegistry().get(sourceId);
    return { mode: await source?.loadMode?.() };
  }, [sourceId]);
  const resource = useAsyncResource({
    key: sourceId ?? '', enabled: Boolean(sourceId), load, retryDelayMs: 1_000, retryOnOnline: true,
  });
  return { ...resource, sourceId, mode: resource.value?.mode };
}
