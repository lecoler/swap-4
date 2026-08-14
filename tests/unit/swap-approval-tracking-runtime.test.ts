import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildErc20ApprovalTransaction } from '../../src/ecosystems/evm/domains/wallet/approval-transaction';
import {
  readPendingSwapApprovalSubmissions,
  savePendingSwapApprovalSubmission,
} from '../../src/ecosystems/evm/domains/wallet/swap-approval-submissions';
import type { WalletState } from '../../src/ecosystems/evm/domains/wallet/wallet-types';
import { trackPendingSwapApprovals } from '../../src/ecosystems/evm/features/swap/page/swap-approval-tracking-runtime';

const waitForSubmittedTxReceiptMock = vi.hoisted(() => vi.fn());
const refreshSwapAllowanceFromApproveTxMock = vi.hoisted(() => vi.fn());

vi.mock('../../src/ecosystems/evm/domains/wallet/transactions', () => ({
  waitForSubmittedTxReceipt: waitForSubmittedTxReceiptMock,
}));

vi.mock('../../src/ecosystems/evm/domains/wallet/wallet-client', () => ({
  createSelectedWalletPublicClient: () => ({ id: 'wallet-public-client' }),
}));

vi.mock('../../src/ecosystems/evm/domains/wallet/swap-allowance-snapshot', () => ({
  refreshSwapAllowanceFromApproveTx: refreshSwapAllowanceFromApproveTxMock,
}));

const wallet: WalletState = {
  walletId: 'metamask',
  chainId: 56,
  account: '0x1111111111111111111111111111111111111111',
  provider: { request: vi.fn() },
};
const token = '0x2222222222222222222222222222222222222222';
const spender = '0x3333333333333333333333333333333333333333';

describe('trackPendingSwapApprovals', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    waitForSubmittedTxReceiptMock.mockResolvedValue({ status: 'success' });
    refreshSwapAllowanceFromApproveTxMock.mockResolvedValue({ status: 'ready', allowance: 1n });
  });

  it('reconciles a restored successful approval through the selected wallet provider', async () => {
    const txHash = `0x${'a'.repeat(64)}` as const;
    const tx = buildErc20ApprovalTransaction(token, spender, 1n);
    savePendingSwapApprovalSubmission({
      schemaVersion: 1,
      stepKind: 'approve',
      chainId: wallet.chainId,
      account: wallet.account,
      token,
      spender,
      tokenSymbol: 'TEST',
      approvalMode: 'exact',
      requiredAmount: '1',
      targetAmount: '1',
      txHash,
      tx,
      allowanceContextKey: 'allowance-context',
      approvalDecisionKey: 'approval-decision',
      tradeContextKey: 'trade-context',
      createdAt: Date.now(),
    });

    await trackPendingSwapApprovals({ wallet });

    expect(refreshSwapAllowanceFromApproveTxMock).toHaveBeenCalledWith({
      chainId: wallet.chainId,
      account: wallet.account,
      approveTx: tx,
      client: { id: 'wallet-public-client' },
    });
    expect(readPendingSwapApprovalSubmissions(wallet.chainId, wallet.account)).toEqual([]);
  });
});
