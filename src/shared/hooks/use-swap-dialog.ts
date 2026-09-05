import { useCallback, useEffect, useState } from 'preact/hooks';

type TokenSide = 'pay' | 'receive';

export type SwapDialog =
  | { kind: 'select'; side: TokenSide }
  | { kind: 'manage'; returnSide?: TokenSide }
  | { kind: 'risk'; side: TokenSide }
  | { kind: 'settings' | 'approvals' | 'chart' | 'route' };

/** Presentation state only. Each ecosystem retains its own trading lifecycle. */
export function useSwapDialog(onBlockingChange?: (open: boolean) => void) {
  const [active, open] = useState<SwapDialog | null>(null);
  const close = useCallback(() => open(null), []);
  const blocking = active !== null;

  useEffect(() => {
    onBlockingChange?.(blocking);
  }, [blocking, onBlockingChange]);
  useEffect(() => () => onBlockingChange?.(false), [onBlockingChange]);

  return { active, open, close };
}
