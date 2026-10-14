import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WalletState } from '../../src/ecosystems/evm/domains/wallet/wallet-types';
import { refreshPostApprovalAllowance } from '../../src/ecosystems/evm/features/swap/page/swap-post-approval-allowance';

const {
  walletPublicClient,
  createSelectedWalletPublicClientMock,
} = vi.hoisted(() => {
  const client = { id: 'wallet-public-client' };
  return {
    walletPublicClient: client,
    createSelectedWalletPublicClientMock: vi.fn(() => client),
  };
});
const refreshSwapAllowanceFromApproveTxMock = vi.hoisted(() => vi.fn());

vi.mock('../../src/ecosystems/evm/domains/wallet/wallet-client', () => ({
  createSelectedWalletPublicClient: createSelectedWalletPublicClientMock,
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

const approveTx = {
  to: '0x2222222222222222222222222222222222222222' as const,
  data: '0x1234' as const,
};

describe('refreshPostApprovalAllowance', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('reconciles a confirmed approval through the selected wallet provider first', async () => {
    const snapshot = { status: 'ready', allowance: 1n };
    refreshSwapAllowanceFromApproveTxMock.mockResolvedValueOnce(snapshot);

    await expect(refreshPostApprovalAllowance({ wallet, approveTx })).resolves.toBe(snapshot);

    expect(createSelectedWalletPublicClientMock).toHaveBeenCalledWith(wallet);
    expect(refreshSwapAllowanceFromApproveTxMock).toHaveBeenCalledOnce();
    expect(refreshSwapAllowanceFromApproveTxMock).toHaveBeenCalledWith({
      chainId: wallet.chainId,
      account: wallet.account,
      approveTx,
      client: walletPublicClient,
    });
  });

  it('falls back to the public allowance reader when the wallet rejects read-only calls', async () => {
    const walletReadError = new Error('wallet does not support eth_call');
    const snapshot = { status: 'ready', allowance: 1n };
    refreshSwapAllowanceFromApproveTxMock
      .mockRejectedValueOnce(walletReadError)
      .mockResolvedValueOnce(snapshot);

    await expect(refreshPostApprovalAllowance({ wallet, approveTx })).resolves.toBe(snapshot);

    expect(refreshSwapAllowanceFromApproveTxMock).toHaveBeenNthCalledWith(1, {
      chainId: wallet.chainId,
      account: wallet.account,
      approveTx,
      client: walletPublicClient,
    });
    expect(refreshSwapAllowanceFromApproveTxMock).toHaveBeenNthCalledWith(2, {
      chainId: wallet.chainId,
      account: wallet.account,
      approveTx,
    });
  });

  it('leaves allowance unresolved without changing the successful receipt when both readers are unavailable', async () => {
    refreshSwapAllowanceFromApproveTxMock.mockRejectedValueOnce(Error('wallet unavailable'))
      .mockRejectedValueOnce(Error('public reader unavailable'));

    await expect(refreshPostApprovalAllowance({ wallet, approveTx })).resolves.toBeUndefined();

    expect(refreshSwapAllowanceFromApproveTxMock).toHaveBeenCalledTimes(2);
  });
});
