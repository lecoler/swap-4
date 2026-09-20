import { useEffect, useRef, useState } from 'preact/hooks';
import { readSwapSharePair, type SwapSharePair } from './swap-share-url';

export function useSwapShareNavigation(onNavigate: (pair: SwapSharePair) => void) {
  const onNavigateRef = useRef(onNavigate);
  onNavigateRef.current = onNavigate;
  const pendingHistoryPairRef = useRef<SwapSharePair | null>(null);
  const [navigationRevision, setNavigationRevision] = useState(0);
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => {
    const onPopState = () => {
      const pair = readSwapSharePair(window.location.pathname, window.location.search);
      pendingHistoryPairRef.current = pair;
      setHydrated(false);
      onNavigateRef.current(pair);
      setNavigationRevision((revision) => revision + 1);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);
  return { pendingHistoryPairRef, navigationRevision, hydrated, setHydrated };
}
