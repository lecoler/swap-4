import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApprovalSpenderDescriptor } from '../../src/ecosystems/evm/domains/wallet/approval-spender-registry';
import {
  clearSwapAllowanceSnapshots,
  getSwapAllowanceSnapshot,
} from '../../src/ecosystems/evm/domains/wallet/swap-allowance-snapshot';
import type { WalletState } from '../../src/ecosystems/evm/domains/wallet/wallet-types';
import { revokeApproval } from '../../src/ecosystems/evm/features/approval-management/approval-revoke-runtime';

const readAllowanceMock = vi.hoisted(() => vi.fn());
const submitApprovalMock = vi.hoisted(() => vi.fn());
const waitReceiptMock = vi.hoisted(() => vi.fn());

vi.mock('../../src/ecosystems/evm/domains/rpc/public-read-client', () => ({
  createPublicReadClient: () => ({ request: vi.fn(async () => '0x01') }),
}));
vi.mock('../../src/ecosystems/evm/domains/wallet/allowance', () => ({
  readErc20Allowance: readAllowanceMock,
}));
vi.mock('../../src/ecosystems/evm/domains/wallet/transactions', () => ({
  submitErc20ApprovalAmount: submitApprovalMock,
  waitForSubmittedTxReceipt: waitReceiptMock,
}));

const token = '0x1111111111111111111111111111111111111111' as const;
const spender = '0x2222222222222222222222222222222222222222' as const;
const account = '0x3333333333333333333333333333333333333333' as const;
const hash = `0x${'4'.repeat(64)}` as const;
const wallet: WalletState = {
  walletId: 'metamask',
  chainId: 56,
  account,
  provider: { request: vi.fn() },
};
const registry: ApprovalSpenderDescriptor[] = [{
  chainId: 56,
  address: spender,
  trustLevel: 'musk-official',
  roles: [{ scope: 'swap', kind: 'routefi-swap-executor', label: 'RouteFi' }],
}];

describe('approval revoke runtime', () => {
  beforeEach(() => {
    localStorage.clear();
    clearSwapAllowanceSnapshots();
    vi.clearAllMocks();
  });

  it('requires reconfirmation when the current allowance changed', async () => {
    readAllowanceMock.mockResolvedValueOnce(6n);
    await expect(revokeApproval({
      wallet,
      chainId: 56,
      token,
      spender,
      expectedAllowance: 5n,
      registry,
    })).resolves.toEqual({ status: 'changed', allowance: 6n });
    expect(submitApprovalMock).not.toHaveBeenCalled();
  });

  it('submits approve zero and only removes the allowance after a real zero reread', async () => {
    readAllowanceMock.mockResolvedValueOnce(5n).mockResolvedValueOnce(0n);
    submitApprovalMock.mockResolvedValueOnce(hash);
    waitReceiptMock.mockResolvedValueOnce({ status: 'success' });
    const result = await revokeApproval({
      wallet,
      chainId: 56,
      token,
      spender,
      expectedAllowance: 5n,
      registry,
    });
    expect(submitApprovalMock).toHaveBeenCalledWith(expect.objectContaining({
      wallet,
      token,
      spender,
      amount: 0n,
    }));
    expect(result).toEqual({ status: 'confirmed', allowance: 0n, txHash: hash });
    expect(getSwapAllowanceSnapshot({ chainId: 56, account, token, spender }))
      .toMatchObject({ status: 'ready', allowance: 0n });
  });

  it('allows a verified external spender without requiring spender bytecode', async () => {
    readAllowanceMock.mockResolvedValueOnce(5n).mockResolvedValueOnce(0n);
    submitApprovalMock.mockResolvedValueOnce(hash);
    waitReceiptMock.mockResolvedValueOnce({ status: 'success' });

    await expect(revokeApproval({
      wallet,
      chainId: 56,
      token,
      spender,
      expectedAllowance: 5n,
      registry: [],
      allowUnregisteredSpender: true,
    })).resolves.toEqual({ status: 'confirmed', allowance: 0n, txHash: hash });
  });
});
