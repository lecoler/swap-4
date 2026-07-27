import { useEffect, useRef } from 'preact/hooks';
import type { TradeRecord } from '../../../domains/history/trade-history';
import type { WalletState } from '../../../domains/wallet/wallet-types';

let runtimePromise: Promise<typeof import('./swap-approval-tracking-runtime')> | undefined;

function loadRuntime() {
  runtimePromise ??= import('./swap-approval-tracking-runtime').catch((error) => {
    runtimePromise = undefined;
    throw error;
  });
  return runtimePromise;
}

export function useSwapApprovalTracking(input: {
  wallet?: WalletState;
  onTradeRecorded?: (record: TradeRecord) => void;
}): void {
  const latest = useRef(input);
  latest.current = input;
  useEffect(() => {
    const wallet = input.wallet;
    if (!wallet) return undefined;
    let active = true;
    void loadRuntime()
      .then((runtime) => active
        ? runtime.trackPendingSwapApprovals({
            wallet,
            onTradeRecorded: (record) => latest.current.onTradeRecorded?.(record),
          })
        : undefined)
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [input.wallet]);
}
