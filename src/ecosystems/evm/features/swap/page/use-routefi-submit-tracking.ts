import { useEffect, useRef } from 'preact/hooks';
import type { TradeRecord } from '../../../domains/history/trade-history';
import { waitForRouteFiAtomicBatchStatus } from '../../../domains/routefi/onchain/batch-submit';
import {
  readPendingRouteFiSubmissions,
  removePendingRouteFiSubmission,
  type PendingRouteFiSubmission,
} from '../../../domains/routefi/onchain/submit-tracking';
import {
  notifyTxFailed,
  notifyTxSubmitted,
  notifyTxSuccess,
} from '../../../domains/tx/tx-notifications';
import { writeApprovedAllowanceFromTx } from '../../../domains/wallet/allowance-readiness';
import type { WalletState } from '../../../domains/wallet/wallet-types';
import { globalRefreshScheduler } from '../../../../../shared/scheduler/global-refresh-scheduler';

const ROUTEFI_SUBMIT_TRACK_INTERVAL_MS = 5_000;

export interface UseRouteFiSubmitTrackingInput {
  wallet?: WalletState;
  onTradeRecorded?: (record: TradeRecord) => void;
  triggerPostTxRefresh: (wallet: WalletState, txHash?: `0x${string}`) => void;
}

function restoreSubmitted(entry: PendingRouteFiSubmission, onTradeRecorded?: (record: TradeRecord) => void): void {
  notifyTxSubmitted({
    id: entry.id,
    chainId: entry.chainId,
    title: entry.record.title ?? (entry.kind === 'approval' ? 'Approval Transaction' : 'Batch Transaction'),
    description: entry.record.description ?? (entry.kind === 'batch' ? entry.batchId : undefined),
    txHash: entry.kind === 'approval' ? entry.txHash : entry.record.txHash,
    createdAt: entry.createdAt,
  });
  onTradeRecorded?.(entry.record);
}

async function trackApproval(
  wallet: WalletState,
  entry: Extract<PendingRouteFiSubmission, { kind: 'approval' }>,
  onTradeRecorded?: (record: TradeRecord) => void,
): Promise<void> {
  try {
    const { waitForSubmittedTxReceipt } = await import('../../../domains/wallet/transactions');
    const receipt = await waitForSubmittedTxReceipt(wallet, entry.txHash);
    if (receipt.status === 'reverted') {
      notifyTxFailed(entry.id);
      onTradeRecorded?.({ ...entry.record, status: 'failed' });
    } else {
      notifyTxSuccess(entry.id);
      writeApprovedAllowanceFromTx({
        chainId: entry.chainId,
        owner: entry.wallet,
        approveTx: entry.approveTx,
      });
      onTradeRecorded?.({ ...entry.record, status: 'success' });
    }
    removePendingRouteFiSubmission(entry.chainId, entry.wallet, entry.id);
  } catch {
    // Receipt provider errors do not establish an on-chain terminal state.
  }
}

async function trackBatch(
  wallet: WalletState,
  entry: Extract<PendingRouteFiSubmission, { kind: 'batch' }>,
  input: UseRouteFiSubmitTrackingInput,
): Promise<void> {
  const result = await waitForRouteFiAtomicBatchStatus(wallet, entry.batchId, { attempts: 1 });
  if (result.state === 'pending') return;
  if (result.state === 'failed') {
    notifyTxFailed(entry.id, result.txHash ? { txHash: result.txHash } : {});
    input.onTradeRecorded?.({ ...entry.record, status: 'failed', txHash: result.txHash });
    removePendingRouteFiSubmission(entry.chainId, entry.wallet, entry.id);
    return;
  }
  notifyTxSuccess(entry.id, { txHash: result.txHash });
  input.onTradeRecorded?.({ ...entry.record, status: 'success', txHash: result.txHash });
  removePendingRouteFiSubmission(entry.chainId, entry.wallet, entry.id);
  input.triggerPostTxRefresh(wallet, result.txHash);
}

export function useRouteFiSubmitTracking(input: UseRouteFiSubmitTrackingInput): void {
  const inputRef = useRef(input);
  inputRef.current = input;

  useEffect(() => {
    if (!input.wallet) return undefined;
    const wallet = input.wallet;
    const run = async () => {
      const latest = inputRef.current;
      const entries = readPendingRouteFiSubmissions(wallet.chainId, wallet.account);
      await Promise.all(entries.map(async (entry) => {
        restoreSubmitted(entry, latest.onTradeRecorded);
        if (entry.kind === 'approval') await trackApproval(wallet, entry, latest.onTradeRecorded);
        else await trackBatch(wallet, entry, latest);
      }));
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
  }, [input.wallet?.account, input.wallet?.chainId, input.wallet?.walletId]);
}
