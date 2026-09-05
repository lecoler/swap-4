import { createLazyModuleLoader } from '../../../../../shared/async/lazy-module';
import { useEffect, useRef } from 'preact/hooks';
import type { TradeRecord } from '../../../domains/history/trade-history';
import type { WalletState } from '../../../domains/wallet/wallet-types';

const loadRuntime = /* @__PURE__ */ createLazyModuleLoader(() => import('./swap-approval-tracking-runtime'));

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
