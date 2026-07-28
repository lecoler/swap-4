import { useEffect, useRef } from 'preact/hooks';
import type { TradeRecord } from '../../../domains/history/trade-history';
import type { WalletState } from '../../../domains/wallet/wallet-types';
import { globalRefreshScheduler } from '../../../../../shared/scheduler/global-refresh-scheduler';

const ROUTEFI_SUBMIT_TRACK_INTERVAL_MS = 5_000;

export interface UseRouteFiSubmitTrackingInput {
  enabled?: boolean;
  wallet?: WalletState;
  onTradeRecorded?: (record: TradeRecord) => void;
  triggerPostTxRefresh: (wallet: WalletState, txHash?: `0x${string}`) => void;
}

export function useRouteFiSubmitTracking(input: UseRouteFiSubmitTrackingInput): void {
  const inputRef = useRef(input);
  inputRef.current = input;

  useEffect(() => {
    if (input.enabled === false || !input.wallet) return undefined;
    const wallet = input.wallet;
    const run = async () => {
      const latest = inputRef.current;
      const runtime = await import('./routefi-submit-tracking-runtime');
      await runtime.trackPendingRouteFiSubmissions({ ...latest, wallet });
    };

    const handle = globalRefreshScheduler.register({
      id: `routefi-submit-tracking:${wallet.chainId}:${wallet.account.toLowerCase()}`,
      intervalMs: ROUTEFI_SUBMIT_TRACK_INTERVAL_MS,
      run,
      visibleOnly: true,
      runImmediately: true,
      skipIfInFlight: true,
    });
    return () => handle.unregister();
  }, [input.enabled, input.wallet?.account, input.wallet?.chainId, input.wallet?.walletId]);
}

export function RouteFiSubmitTrackingEffectHost(input: UseRouteFiSubmitTrackingInput) {
  useRouteFiSubmitTracking(input);
  return null;
}
