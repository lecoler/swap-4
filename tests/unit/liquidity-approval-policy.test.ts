import { decodeFunctionData, erc20Abi } from 'viem';
import { describe, expect, it, vi } from 'vitest';
import type { Eip1193Provider, WalletState } from '../../src/ecosystems/evm/domains/wallet/wallet-types';

const mocked = vi.hoisted(() => ({
  allowance: 0n,
}));

vi.mock('../../src/ecosystems/evm/domains/rpc/public-read-client', () => ({
  createPublicReadClient: () => ({
    readContract: vi.fn().mockImplementation(async () => mocked.allowance),
    waitForTransactionReceipt: vi.fn(),
  }),
}));

import { resolveLiquidityApprovalTxs } from '../../src/ecosystems/evm/features/liquidity/liquidity-transactions';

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
  it.each([
    ['Uniswap V2 Router', '0x7a250d5630B4cF539739dF2C5dAcb4c659F2488D'],
    ['Uniswap V3 PositionManager', '0xC36442b4a4522E871399CD717aBDD847Ab11FE88'],
  ] as const)('resets Ethereum USDT before approving %s', async (_label, spender) => {
    mocked.allowance = 1n;
    const txs = await resolveLiquidityApprovalTxs(wallet(1), [{
      token: ethereumUsdt,
      spender,
      amount: 100n,
    }]);

    expect(approvalAmounts(txs)).toEqual([0n, 100n]);
    expect(txs.map((tx) => tx.to)).toEqual([ethereumUsdt, ethereumUsdt]);
  });

  it.each([56, 8453])('keeps chain %s at one direct approval', async (chainId) => {
    mocked.allowance = 1n;
    const txs = await resolveLiquidityApprovalTxs(wallet(chainId), [{
      token: ethereumUsdt,
      spender: '0x2222222222222222222222222222222222222222',
      amount: 100n,
    }]);

    expect(approvalAmounts(txs)).toEqual([100n]);
  });
});
