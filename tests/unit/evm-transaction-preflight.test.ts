import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  prepareEvmTransactionForSubmission,
} from '../../src/ecosystems/evm/domains/wallet/transaction-preflight';
import type {
  Eip1193Provider,
  WalletState,
} from '../../src/ecosystems/evm/domains/wallet/wallet-types';

const publicReadClientMock = vi.hoisted(() => ({
  estimateGas: vi.fn(),
}));

vi.mock('../../src/ecosystems/evm/domains/rpc/public-read-client', () => ({
  createPublicReadClient: vi.fn(() => publicReadClientMock),
}));

const tx = {
  to: '0x2222222222222222222222222222222222222222',
  data: '0x1234',
  value: '1',
  gasPrice: '60000000',
} as const;

function createWallet(estimateGas: () => unknown): WalletState {
  const provider: Eip1193Provider = {
    request: async <T = unknown>({ method }: { method: string }) => {
      if (method === 'eth_estimateGas') return estimateGas() as T;
      throw new Error(`Unexpected wallet method ${method}`);
    },
  };
  return {
    provider,
    walletId: 'metamask',
    account: '0x1111111111111111111111111111111111111111',
    chainId: 56,
  };
}

describe('EVM transaction preflight', () => {
  beforeEach(() => {
    publicReadClientMock.estimateGas.mockReset();
  });

  it('estimates against the selected wallet RPC and adds a 20% gas limit buffer', async () => {
    const prepared = await prepareEvmTransactionForSubmission(
      createWallet(() => '0x186a0'),
      tx,
    );

    expect(prepared).toEqual({ ...tx, gas: '120000' });
    expect(publicReadClientMock.estimateGas).not.toHaveBeenCalled();
  });

  it('falls back to the public RPC only for infrastructure failures', async () => {
    publicReadClientMock.estimateGas.mockResolvedValueOnce(200_000n);
    const prepared = await prepareEvmTransactionForSubmission(
      createWallet(() => {
        throw new Error('network timeout');
      }),
      tx,
    );

    expect(prepared.gas).toBe('240000');
    expect(publicReadClientMock.estimateGas).toHaveBeenCalledOnce();
  });

  it('does not hide deterministic contract reverts behind another RPC', async () => {
    await expect(prepareEvmTransactionForSubmission(
      createWallet(() => {
        throw new Error('execution reverted: INSUFFICIENT_OUTPUT_AMOUNT');
      }),
      tx,
    )).rejects.toThrow(/execution reverted/);
    expect(publicReadClientMock.estimateGas).not.toHaveBeenCalled();
  });
});
