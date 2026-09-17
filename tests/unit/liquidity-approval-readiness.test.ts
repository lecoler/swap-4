import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Eip1193Provider, WalletState } from '../../src/ecosystems/evm/domains/wallet/wallet-types';
import type { LiquidityTxPlan } from '../../src/ecosystems/evm/features/liquidity/types';

const { publicClient } = vi.hoisted(() => ({
  publicClient: {
    readContract: vi.fn(),
    waitForTransactionReceipt: vi.fn(),
  },
}));

vi.mock('../../src/ecosystems/evm/domains/rpc/public-read-client', () => ({
  createPublicReadClient: () => publicClient,
  createPublicEstimateGasClient: () => ({ estimateGas: vi.fn(async () => 100_000n) }),
}));

import { submitLiquidityTxWithApprovals } from '../../src/ecosystems/evm/features/liquidity/liquidity-transactions';

const account = '0x1111111111111111111111111111111111111111';
const token = '0x2222222222222222222222222222222222222222';
const spender = '0x3333333333333333333333333333333333333333';

function createWallet(sent: unknown[]): WalletState {
  const provider: Eip1193Provider = {
    request: async <T = unknown>({ method, params }: { method: string; params?: unknown[] | Record<string, unknown> }) => {
      if (method === 'eth_chainId') return '0x38' as T;
      if (method === 'eth_estimateGas') throw new Error('Gas estimation must use the built-in RPC');
      if (method === 'eth_sendTransaction') {
        sent.push(Array.isArray(params) ? params[0] : params);
        return `0x${'a'.repeat(64)}` as T;
      }
      return null as T;
    },
  };
  return { provider, walletId: 'metamask', account, chainId: 56 };
}

const removeTx: LiquidityTxPlan = {
  to: spender,
  data: '0x1234',
  description: 'remove liquidity',
};

describe('liquidity approval readiness', () => {
  beforeEach(() => {
    publicClient.readContract.mockReset();
    publicClient.waitForTransactionReceipt.mockReset();
    publicClient.waitForTransactionReceipt.mockResolvedValue({ status: 'success' });
  });

  it('stops before the Router call when balance became insufficient', async () => {
    const sent: unknown[] = [];
    publicClient.readContract.mockImplementation(async ({ functionName }: { functionName: string }) => {
      if (functionName === 'balanceOf') return 9n;
      if (functionName === 'allowance') return 100n;
      throw new Error(`unexpected ${functionName}`);
    });

    await expect(submitLiquidityTxWithApprovals(
      createWallet(sent),
      removeTx,
      [{ token, spender, amount: 10n }],
      'exact',
    )).rejects.toThrow();

    expect(sent).toEqual([]);
  });

  it('re-reads allowance after approval and blocks a token that did not apply the requested amount', async () => {
    const sent: unknown[] = [];
    publicClient.readContract.mockImplementation(async ({ functionName }: { functionName: string }) => {
      if (functionName === 'balanceOf') return 100n;
      if (functionName === 'allowance') return 0n;
      throw new Error(`unexpected ${functionName}`);
    });

    await expect(submitLiquidityTxWithApprovals(
      createWallet(sent),
      removeTx,
      [{ token, spender, amount: 10n }],
      'exact',
    )).rejects.toThrow();

    expect(sent).toHaveLength(1);
    expect(publicClient.waitForTransactionReceipt).toHaveBeenCalledTimes(1);
  });
});
