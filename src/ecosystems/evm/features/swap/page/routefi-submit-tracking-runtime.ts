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
import {
  refreshSwapAllowanceFromApproveTx,
  refreshSwapAllowanceSnapshot,
} from '../../../domains/wallet/swap-allowance-snapshot';
import type { WalletState } from '../../../domains/wallet/wallet-types';
import type { UseRouteFiSubmitTrackingInput } from './use-routefi-submit-tracking';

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
      await refreshSwapAllowanceFromApproveTx({
        chainId: entry.chainId,
        account: entry.wallet,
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
  if (entry.context) {
    void refreshSwapAllowanceSnapshot({
      chainId: entry.chainId,
      account: entry.wallet,
      token: entry.context.tokenInAddress,
      spender: entry.context.spender,
    }).catch(() => undefined);
  }
  input.triggerPostTxRefresh(wallet, result.txHash);
}

export async function trackPendingRouteFiSubmissions(input: UseRouteFiSubmitTrackingInput & {
  wallet: WalletState;
}): Promise<void> {
  const entries = readPendingRouteFiSubmissions(input.wallet.chainId, input.wallet.account);
  await Promise.all(entries.map(async (entry) => {
    restoreSubmitted(entry, input.onTradeRecorded);
    if (entry.kind === 'approval') await trackApproval(input.wallet, entry, input.onTradeRecorded);
    else await trackBatch(input.wallet, entry, input);
  }));
}
