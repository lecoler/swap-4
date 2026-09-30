import type { TradeRecord } from '../../../domains/history/trade-history';
import { waitForOnchainAtomicBatchStatus } from '../../../domains/wallet/onchain-atomic-batch';
import type { PendingOnchainSubmission } from '../../../domains/wallet/onchain-submit-tracking';
import {
  notifyTxFailed,
  notifyTxSubmitted,
  notifyTxSuccess,
} from '../../../domains/tx/tx-notifications';
import { refreshSwapAllowanceSnapshot } from '../../../domains/wallet/swap-allowance-snapshot';
import type { WalletState } from '../../../domains/wallet/wallet-types';
import { refreshPostApprovalAllowance } from './swap-post-approval-allowance';
import type { UseOnchainSubmitTrackingInput } from './use-onchain-submit-tracking';
import { getKnownAggregatorDeployment } from '../../../domains/swap-aggregator/config';
import { isUnifiedSwapRuntime } from '../../../domains/unified/core/chain-engine';

/** Keep engine dispatch out of the Swap page's initial bundle. */
export async function trackCurrentOnchainSubmissions(input: UseOnchainSubmitTrackingInput & { wallet: WalletState }): Promise<void> {
  if (getKnownAggregatorDeployment(input.wallet.chainId)) {
    const runtime = await import('./aggregator-submit-tracking-runtime');
    await runtime.trackPendingAggregatorSubmissions(input);
  }
  if (isUnifiedSwapRuntime(input.wallet.chainId)) {
    const runtime = await import('./unified-submit-tracking-runtime');
    await runtime.trackPendingUnifiedSubmissions(input);
  } else {
    const runtime = await import('./routefi-submit-tracking-runtime');
    await runtime.trackPendingRouteFiSubmissions(input);
  }
}

export interface OnchainSubmitTrackingAdapter {
  read: (chainId: number, wallet: string) => PendingOnchainSubmission[];
  remove: (chainId: number, wallet: string, id: string) => void;
}

function restoreSubmitted(entry: PendingOnchainSubmission, onTradeRecorded?: (record: TradeRecord) => void): void {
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
  entry: Extract<PendingOnchainSubmission, { kind: 'approval' }>,
  adapter: OnchainSubmitTrackingAdapter,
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
      await refreshPostApprovalAllowance({ wallet, approveTx: entry.approveTx });
      onTradeRecorded?.({ ...entry.record, status: 'success' });
    }
    adapter.remove(entry.chainId, entry.wallet, entry.id);
  } catch {
    // Receipt provider errors do not establish an on-chain terminal state.
  }
}

async function trackBatch(
  wallet: WalletState,
  entry: Extract<PendingOnchainSubmission, { kind: 'batch' }>,
  input: UseOnchainSubmitTrackingInput,
  adapter: OnchainSubmitTrackingAdapter,
): Promise<void> {
  const result = await waitForOnchainAtomicBatchStatus(wallet, entry.batchId, { attempts: 1 });
  if (result.state === 'pending') return;
  if (result.state === 'failed') {
    notifyTxFailed(entry.id, result.txHash ? { txHash: result.txHash } : {});
    input.onTradeRecorded?.({ ...entry.record, status: 'failed', txHash: result.txHash });
    adapter.remove(entry.chainId, entry.wallet, entry.id);
    return;
  }
  notifyTxSuccess(entry.id, { txHash: result.txHash });
  input.onTradeRecorded?.({ ...entry.record, status: 'success', txHash: result.txHash });
  adapter.remove(entry.chainId, entry.wallet, entry.id);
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

export async function trackPendingOnchainSubmissions(
  input: UseOnchainSubmitTrackingInput & { wallet: WalletState },
  adapter: OnchainSubmitTrackingAdapter,
): Promise<void> {
  const entries = adapter.read(input.wallet.chainId, input.wallet.account);
  await Promise.all(entries.map(async (entry) => {
    restoreSubmitted(entry, input.onTradeRecorded);
    if (entry.kind === 'approval') await trackApproval(input.wallet, entry, adapter, input.onTradeRecorded);
    else await trackBatch(input.wallet, entry, input, adapter);
  }));
}
