import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  EVM_ESTIMATE_GAS_TIMEOUT_MS,
  prepareEvmTransactionForSubmission,
} from '../../src/ecosystems/evm/domains/wallet/transaction-preflight';
import type {
  Eip1193Provider,
  WalletState,
} from '../../src/ecosystems/evm/domains/wallet/wallet-types';

const publicReadClientMock = vi.hoisted(() => ({
  estimateGas: vi.fn(),
}));
const selectedReadClientMock = vi.hoisted(() => ({
  estimateGas: vi.fn(),
}));

vi.mock('../../src/ecosystems/evm/domains/rpc/public-read-client', () => ({
  createPublicEstimateGasClient: vi.fn(() => publicReadClientMock),
}));
vi.mock('../../src/ecosystems/evm/domains/wallet/wallet-client', () => ({
  createSelectedWalletPublicClient: vi.fn(() => selectedReadClientMock),
}));

const tx = {
  to: '0x2222222222222222222222222222222222222222',
  data: '0x1234',
  value: '1',
  gasPrice: '60000000',
} as const;

function createWallet(): WalletState {
  const provider: Eip1193Provider = {
    request: async ({ method }: { method: string }) => {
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
    selectedReadClientMock.estimateGas.mockReset();
  });

  it('estimates against the selected built-in RPC and adds a 20% gas limit buffer', async () => {
    publicReadClientMock.estimateGas.mockResolvedValueOnce(100_000n);
    const prepared = await prepareEvmTransactionForSubmission(
      createWallet(),
      tx,
    );

    expect(prepared).toEqual({ ...tx, gas: '120000' });
    expect(selectedReadClientMock.estimateGas).not.toHaveBeenCalled();
  });

  it('surfaces infrastructure failures without retrying another RPC', async () => {
    publicReadClientMock.estimateGas.mockRejectedValueOnce(new Error('network timeout'));
    await expect(prepareEvmTransactionForSubmission(
      createWallet(),
      tx,
    )).rejects.toThrow('network timeout');

    expect(publicReadClientMock.estimateGas).toHaveBeenCalledOnce();
    expect(selectedReadClientMock.estimateGas).not.toHaveBeenCalled();
  });

  it('surfaces the selected RPC timeout without retrying another RPC', async () => {
    vi.useFakeTimers();
    publicReadClientMock.estimateGas.mockImplementationOnce(() => new Promise<bigint>(() => undefined));
    const preparedPromise = prepareEvmTransactionForSubmission(createWallet(), tx);
    const rejected = expect(preparedPromise).rejects.toMatchObject({ name: 'TimeoutError' });

    await vi.advanceTimersByTimeAsync(EVM_ESTIMATE_GAS_TIMEOUT_MS);

    await rejected;
    expect(publicReadClientMock.estimateGas).toHaveBeenCalledOnce();
    expect(selectedReadClientMock.estimateGas).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it('does not hide deterministic contract reverts behind another RPC', async () => {
    publicReadClientMock.estimateGas.mockRejectedValueOnce(
      new Error('execution reverted: INSUFFICIENT_OUTPUT_AMOUNT'),
    );
    await expect(prepareEvmTransactionForSubmission(
      createWallet(),
      tx,
    )).rejects.toThrow(/execution reverted/);
    expect(selectedReadClientMock.estimateGas).not.toHaveBeenCalled();
  });

  it('surfaces a reasonless RPC revert without retrying another RPC', async () => {
    const emptyRevert = Object.assign(new Error('execution reverted'), { data: '0x' });
    publicReadClientMock.estimateGas.mockRejectedValueOnce(emptyRevert);

    await expect(prepareEvmTransactionForSubmission(createWallet(), tx))
      .rejects.toThrow(/execution reverted/);
    expect(publicReadClientMock.estimateGas).toHaveBeenCalledOnce();
    expect(selectedReadClientMock.estimateGas).not.toHaveBeenCalled();
  });
});
