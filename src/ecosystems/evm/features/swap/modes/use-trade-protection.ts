import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { TradeProtectionAdapter, TradeProtectionInput, TradeProtectionView } from './protection';

const INELIGIBLE: TradeProtectionView = {
  resolution: { status: 'ineligible' }, resolutionKey: 'ineligible', refreshKey: '',
};

export function useTradeProtection(adapter: TradeProtectionAdapter | undefined, input: TradeProtectionInput) {
  const session = useMemo(() => adapter?.createSession(), [adapter]);
  const [,refresh] = useState(0);
  const view = session?.read(input) ?? INELIGIBLE;
  const identity = useRef('');
  identity.current = view.requestIdentity ?? '';

  useEffect(() => session?.measure(() => refresh((revision) => revision + 1)), [session, view.refreshKey]);
  useEffect(() => {
    if (!view.wakeAt) return;
    const timer = setTimeout(() => refresh((revision) => revision + 1), Math.max(0, view.wakeAt - Date.now() + 1));
    return () => clearTimeout(timer);
  }, [view.wakeAt]);

  return { ...view, identity };
}
