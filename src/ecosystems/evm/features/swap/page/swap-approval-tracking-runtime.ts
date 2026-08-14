import type { TradeRecord } from '../../../domains/history/trade-history';
import { notifyTxFailed, notifyTxSubmitted, notifyTxSuccess } from '../../../domains/tx/tx-notifications';
import {
  readPendingSwapApprovalSubmissions,
  removePendingSwapApprovalSubmission,
} from '../../../domains/wallet/swap-approval-submissions';
import { refreshSwapAllowanceFromApproveTx } from '../../../domains/wallet/swap-allowance-snapshot';
import { waitForSubmittedTxReceipt } from '../../../domains/wallet/transactions';
import type { WalletState } from '../../../domains/wallet/wallet-types';
import { t } from '../../../../../shared/i18n';
import { refreshPostApprovalAllowance } from './swap-post-approval-allowance';

export async function trackPendingSwapApprovals(input: {
  wallet: WalletState;
  onTradeRecorded?: (record: TradeRecord) => void;
}): Promise<void> {
  const entries = readPendingSwapApprovalSubmissions(
    input.wallet.chainId,
    input.wallet.account,
  );
  await Promise.all(entries.map(async (entry) => {
    const id = `swap:approval:${entry.chainId}:${entry.txHash.toLowerCase()}`;
    const title = entry.stepKind === 'reset'
      ? t('Reset Approval Transaction')
      : t('Approval Transaction');
    const record: TradeRecord = {
      id,
      chainId: entry.chainId,
      wallet: entry.account,
      type: 'approve',
      status: 'submitted',
      title,
      tokenInSymbol: entry.tokenSymbol,
      txHash: entry.txHash,
      createdAt: entry.createdAt,
    };
    notifyTxSubmitted({
      id,
      chainId: entry.chainId,
      title,
      txHash: entry.txHash,
      createdAt: entry.createdAt,
    });
    input.onTradeRecorded?.(record);
    try {
      const receipt = await waitForSubmittedTxReceipt(input.wallet, entry.txHash);
      if (receipt.status === 'reverted') {
        await refreshSwapAllowanceFromApproveTx({
          chainId: entry.chainId,
          account: entry.account,
          approveTx: entry.tx,
        }).catch(() => undefined);
        removePendingSwapApprovalSubmission(entry.chainId, entry.account, entry.txHash);
        notifyTxFailed(id, { txHash: entry.txHash });
        input.onTradeRecorded?.({ ...record, status: 'failed' });
        return;
      }
      await refreshPostApprovalAllowance({ wallet: input.wallet, approveTx: entry.tx });
      removePendingSwapApprovalSubmission(entry.chainId, entry.account, entry.txHash);
      notifyTxSuccess(id, { txHash: entry.txHash });
      input.onTradeRecorded?.({ ...record, status: 'success' });
    } catch {
      // Keep the record for the next page/account restore when receipt or allowance is unknown.
    }
  }));
}
