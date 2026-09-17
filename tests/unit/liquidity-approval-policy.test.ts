import { decodeFunctionData, erc20Abi } from 'viem';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Eip1193Provider, WalletState } from '../../src/ecosystems/evm/domains/wallet/wallet-types';
import { MAX_UINT256_APPROVAL } from '../../src/ecosystems/evm/domains/wallet/approval';

const mocked = vi.hoisted(() => ({
  allowance: 0n,
  balance: (1n << 256n) - 1n,
  waitForTransactionReceipt: vi.fn(),
}));

vi.mock('../../src/ecosystems/evm/domains/rpc/public-read-client', () => ({
  createPublicEstimateGasClient: () => ({ estimateGas: vi.fn(async () => 100_000n) }),
  createPublicReadClient: () => ({
    readContract: vi.fn().mockImplementation(async (request: { functionName: string }) => (
      request.functionName === 'balanceOf' ? mocked.balance : mocked.allowance
    )),
    waitForTransactionReceipt: mocked.waitForTransactionReceipt,
  }),
}));

import {
  resolveLiquidityBalanceShortfalls,
  resolveLiquidityApprovalTxs,
  submitLiquidityApprovalTxs,
} from '../../src/ecosystems/evm/features/liquidity/liquidity-transactions';

const account = '0x1111111111111111111111111111111111111111' as const;
const ethereumUsdt = '0xdAC17F958D2ee523a2206206994597C13D831ec7' as const;

function wallet(chainId: number): WalletState {
  return {
    walletId: 'metamask',
    account,
    chainId,
    provider: { request: vi.fn() as Eip1193Provider['request'] },
  };
}

function approvalAmounts(txs: Awaited<ReturnType<typeof resolveLiquidityApprovalTxs>>): bigint[] {
  return txs.map((tx) => {
    const decoded = decodeFunctionData({ abi: erc20Abi, data: tx.data });
    if (decoded.functionName !== 'approve') throw new Error('Expected approve transaction');
    return decoded.args[1];
  });
}

describe('liquidity approval policy', () => {
  beforeEach(() => {
    mocked.balance = (1n << 256n) - 1n;
    mocked.waitForTransactionReceipt.mockReset();
    mocked.waitForTransactionReceipt.mockResolvedValue({ status: 'success' });
  });

  it('compares the latest ERC-20 balance in raw units before adding liquidity', async () => {
    mocked.balance = 999999999999999999n;

    await expect(resolveLiquidityBalanceShortfalls(wallet(56), [{
      token: ethereumUsdt,
      spender: '0x2222222222222222222222222222222222222222',
      amount: 1000000000000000000n,
    }])).resolves.toEqual([{
      token: ethereumUsdt.toLowerCase(),
      requiredAmount: 1000000000000000000n,
      currentBalance: 999999999999999999n,
    }]);

    mocked.balance = 1000000000000000000n;
    await expect(resolveLiquidityBalanceShortfalls(wallet(56), [{
      token: ethereumUsdt,
      spender: '0x2222222222222222222222222222222222222222',
      amount: 1000000000000000000n,
    }])).resolves.toEqual([]);
  });

  it.each([
    ['Uniswap V2 Router', '0x7a250d5630B4cF539739dF2C5dAcb4c659F2488D'],
    ['Uniswap V3 PositionManager', '0xC36442b4a4522E871399CD717aBDD847Ab11FE88'],
  ] as const)('resets Ethereum USDT before approving %s', async (_label, spender) => {
    mocked.allowance = 1n;
    const txs = await resolveLiquidityApprovalTxs(wallet(1), [{
      token: ethereumUsdt,
      spender,
      amount: 100n,
    }], 'exact');

    expect(approvalAmounts(txs)).toEqual([0n, 100n]);
    expect(txs.map((tx) => tx.to)).toEqual([ethereumUsdt, ethereumUsdt]);
  });

  it.each([56, 8453])('keeps chain %s at one direct approval', async (chainId) => {
    mocked.allowance = 1n;
    const txs = await resolveLiquidityApprovalTxs(wallet(chainId), [{
      token: ethereumUsdt,
      spender: '0x2222222222222222222222222222222222222222',
      amount: 100n,
    }], 'exact');

    expect(approvalAmounts(txs)).toEqual([100n]);
  });

  it('uses uint256.max when unlimited approval is enabled and allowance is insufficient', async () => {
    mocked.allowance = 0n;

    const txs = await resolveLiquidityApprovalTxs(wallet(56), [{
      token: ethereumUsdt,
      spender: '0x2222222222222222222222222222222222222222',
      amount: 100n,
    }], 'unlimited');

    expect(approvalAmounts(txs)).toEqual([MAX_UINT256_APPROVAL]);
  });

  it('reduces excessive allowance to the required amount in precise mode', async () => {
    mocked.allowance = MAX_UINT256_APPROVAL;

    const txs = await resolveLiquidityApprovalTxs(wallet(56), [{
      token: ethereumUsdt,
      spender: '0x2222222222222222222222222222222222222222',
      amount: 100n,
    }], 'exact');

    expect(approvalAmounts(txs)).toEqual([100n]);
  });

  it('reuses a sufficient finite allowance in unlimited mode', async () => {
    mocked.allowance = 100n;

    await expect(resolveLiquidityApprovalTxs(wallet(56), [{
      token: ethereumUsdt,
      spender: '0x2222222222222222222222222222222222222222',
      amount: 100n,
    }], 'unlimited')).resolves.toEqual([]);
  });

  it('stops the liquidity flow when an approval receipt reverted', async () => {
    const txHash = `0x${'a'.repeat(64)}` as const;
    mocked.waitForTransactionReceipt.mockResolvedValueOnce({ status: 'reverted' });
    const provider: Eip1193Provider = {
      request: vi.fn(async <T = unknown>({ method }: { method: string }) => {
        if (method === 'eth_chainId') return '0x38' as T;
        if (method === 'eth_estimateGas') throw new Error('Gas estimation must use the built-in RPC');
        if (method === 'eth_sendTransaction') return txHash as T;
        return null as T;
      }) as Eip1193Provider['request'],
    };

    await expect(submitLiquidityApprovalTxs(
      { ...wallet(56), provider },
      [{
        to: ethereumUsdt,
        data: '0x1234',
        description: 'approve liquidity token',
      }],
    )).rejects.toThrow();

    expect(mocked.waitForTransactionReceipt).toHaveBeenCalledWith({ hash: txHash });
  });
});
