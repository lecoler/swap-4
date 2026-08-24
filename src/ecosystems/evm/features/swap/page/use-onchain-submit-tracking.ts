import { useEffect, useRef } from 'preact/hooks';
import type { TradeRecord } from '../../../domains/history/trade-history';
import { isUnifiedSwapRuntime } from '../../../domains/unified/core/chain-engine';
import type { WalletState } from '../../../domains/wallet/wallet-types';
import { globalRefreshScheduler } from '../../../../../shared/scheduler/global-refresh-scheduler';

const ONCHAIN_SUBMIT_TRACK_INTERVAL_MS = 5_000;

export interface UseOnchainSubmitTrackingInput {
  enabled?: boolean;
  wallet?: WalletState;
  onTradeRecorded?: (record: TradeRecord) => void;
  triggerPostTxRefresh: (wallet: WalletState, txHash?: `0x${string}`) => void;
}

export function useOnchainSubmitTracking(input: UseOnchainSubmitTrackingInput): void {
  const inputRef = useRef(input);
  inputRef.current = input;

  useEffect(() => {
    if (input.enabled === false || !input.wallet) return undefined;
    const wallet = input.wallet;
    const unified = isUnifiedSwapRuntime(wallet.chainId);
    const run = async () => {
      const latest = inputRef.current;
      if (unified) {
        const runtime = await import('./unified-submit-tracking-runtime');
        await runtime.trackPendingUnifiedSubmissions({ ...latest, wallet });
      } else {
        const runtime = await import('./routefi-submit-tracking-runtime');
        await runtime.trackPendingRouteFiSubmissions({ ...latest, wallet });
      }
    };

    const handle = globalRefreshScheduler.register({
      id: `${unified ? 'unified' : 'routefi'}-submit-tracking:${wallet.chainId}:${wallet.account.toLowerCase()}`,
      intervalMs: ONCHAIN_SUBMIT_TRACK_INTERVAL_MS,
      run,
      visibleOnly: true,
      runImmediately: true,
      skipIfInFlight: true,
    });
    return () => handle.unregister();
  }, [input.enabled, input.wallet?.account, input.wallet?.chainId, input.wallet?.walletId]);
}

export function OnchainSubmitTrackingEffectHost(input: UseOnchainSubmitTrackingInput) {
  useOnchainSubmitTracking(input);
  return null;
}
