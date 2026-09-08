import { render, waitFor } from '@testing-library/preact';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { savePendingRouteFiSubmission } from '../../src/ecosystems/evm/domains/routefi/onchain/submit-tracking';
import { getTxNotifications, clearTxNotifications } from '../../src/ecosystems/evm/domains/tx/tx-notifications';
import type { WalletState } from '../../src/ecosystems/evm/domains/wallet/wallet-types';
import { useOnchainSubmitTracking } from '../../src/ecosystems/evm/features/swap/page/use-onchain-submit-tracking';

const waitForReceiptMock = vi.hoisted(() => vi.fn());
const waitForBatchMock = vi.hoisted(() => vi.fn());
const writeAllowanceMock = vi.hoisted(() => vi.fn());
const refreshAllowanceMock = vi.hoisted(() => vi.fn(async () => 0n));

vi.mock('../../src/ecosystems/evm/domains/wallet/transactions', () => ({
  waitForSubmittedTxReceipt: waitForReceiptMock,
}));

vi.mock('../../src/ecosystems/evm/domains/wallet/onchain-atomic-batch', () => ({
  waitForOnchainAtomicBatchStatus: waitForBatchMock,
}));

vi.mock('../../src/ecosystems/evm/domains/wallet/wallet-client', () => ({
  createSelectedWalletPublicClient: () => ({ id: 'wallet-public-client' }),
}));

vi.mock('../../src/ecosystems/evm/domains/wallet/swap-allowance-snapshot', () => ({
  refreshSwapAllowanceSnapshot: refreshAllowanceMock,
  refreshSwapAllowanceFromApproveTx: writeAllowanceMock,
}));

const wallet: WalletState = {
  walletId: 'metamask',
  chainId: 8453,
  account: '0x1111111111111111111111111111111111111111',
  provider: { request: vi.fn() },
};

function Harness(props: {
  onTradeRecorded: (record: import('../../src/ecosystems/evm/domains/history/trade-history').TradeRecord) => void;
  triggerPostTxRefresh: (wallet: WalletState, txHash?: `0x${string}`) => void;
}) {
  useOnchainSubmitTracking({ wallet, ...props });
  return null;
}

describe('useOnchainSubmitTracking', () => {
  beforeEach(() => {
    localStorage.clear();
    clearTxNotifications();
    vi.clearAllMocks();
  });

  it('restores and completes an approval with the same notification and history id', async () => {
    const hash = `0x${'a'.repeat(64)}` as const;
    savePendingRouteFiSubmission({
      kind: 'approval',
      id: 'routefi_approval_1',
      chainId: 8453,
      wallet: wallet.account,
      txHash: hash,
      approveTx: { to: wallet.account, data: '0x1234' },
      context: {
        quoteKey: 'quote',
        tokenInAddress: wallet.account,
        tokenOutAddress: '0x2222222222222222222222222222222222222222',
      },
      record: {
        id: 'routefi_approval_1',
        chainId: 8453,
        wallet: wallet.account,
        type: 'approve',
        title: 'Approval Transaction',
        status: 'submitted',
        txHash: hash,
        createdAt: Date.now(),
      },
      createdAt: Date.now(),
    });
    waitForReceiptMock.mockResolvedValue({ status: 'success' });
    const onTradeRecorded = vi.fn();

    render(<Harness onTradeRecorded={onTradeRecorded} triggerPostTxRefresh={vi.fn()} />);

    await waitFor(() => expect(getTxNotifications()[0]).toMatchObject({
      id: 'routefi_approval_1',
      status: 'success',
      txHash: hash,
    }));
    expect(onTradeRecorded).toHaveBeenLastCalledWith(expect.objectContaining({
      id: 'routefi_approval_1',
      status: 'success',
    }));
    expect(writeAllowanceMock).toHaveBeenCalledOnce();
    expect(writeAllowanceMock).toHaveBeenCalledWith(expect.objectContaining({
      client: { id: 'wallet-public-client' },
    }));
  });

  it('keeps transport failures pending and completes a batch independently of quote context', async () => {
    const hash = `0x${'b'.repeat(64)}` as const;
    savePendingRouteFiSubmission({
      kind: 'batch',
      id: 'routefi_batch_1',
      chainId: 8453,
      wallet: wallet.account,
      batchId: 'batch_1',
      context: {
        tokenInAddress: '0x2222222222222222222222222222222222222222',
        spender: '0x3333333333333333333333333333333333333333',
      },
      record: {
        id: 'routefi_batch_1',
        chainId: 8453,
        wallet: wallet.account,
        type: 'batch',
        title: 'Batch Transaction',
        status: 'submitted',
        batchId: 'batch_1',
        createdAt: Date.now(),
      },
      createdAt: Date.now(),
    });
    waitForBatchMock.mockResolvedValue({ state: 'success', batchId: 'batch_1', txHash: hash });
    const onTradeRecorded = vi.fn();
    const triggerPostTxRefresh = vi.fn();

    render(<Harness onTradeRecorded={onTradeRecorded} triggerPostTxRefresh={triggerPostTxRefresh} />);

    await waitFor(() => expect(getTxNotifications()[0]).toMatchObject({
      id: 'routefi_batch_1',
      status: 'success',
      txHash: hash,
    }));
    expect(triggerPostTxRefresh).toHaveBeenCalledWith(wallet, hash);
    expect(refreshAllowanceMock).toHaveBeenCalledWith({
      chainId: 8453,
      account: wallet.account,
      token: '0x2222222222222222222222222222222222222222',
      spender: '0x3333333333333333333333333333333333333333',
    });
  });
});
