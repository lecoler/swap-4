import { beforeEach, describe, expect, it, vi } from 'vitest';
import { toFunctionSelector } from 'viem';
import {
  EVM_WALLET_ESTIMATE_TIMEOUT_MS,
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
  createPublicReadClient: vi.fn(() => publicReadClientMock),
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

  it('estimates against the selected wallet RPC and adds a 20% gas limit buffer', async () => {
    selectedReadClientMock.estimateGas.mockResolvedValueOnce(100_000n);
    const prepared = await prepareEvmTransactionForSubmission(
      createWallet(),
      tx,
    );

    expect(prepared).toEqual({ ...tx, gas: '120000' });
    expect(publicReadClientMock.estimateGas).not.toHaveBeenCalled();
  });

  it('falls back to the public RPC only for infrastructure failures', async () => {
    publicReadClientMock.estimateGas.mockResolvedValueOnce(200_000n);
    selectedReadClientMock.estimateGas.mockRejectedValueOnce(new Error('network timeout'));
    const prepared = await prepareEvmTransactionForSubmission(
      createWallet(),
      tx,
    );

    expect(prepared.gas).toBe('240000');
    expect(publicReadClientMock.estimateGas).toHaveBeenCalledOnce();
  });

  it('falls back instead of waiting forever when the wallet estimate RPC stalls', async () => {
    vi.useFakeTimers();
    selectedReadClientMock.estimateGas.mockImplementationOnce(() => new Promise<bigint>(() => undefined));
    publicReadClientMock.estimateGas.mockResolvedValueOnce(200_000n);
    const preparedPromise = prepareEvmTransactionForSubmission(createWallet(), tx);

    await vi.advanceTimersByTimeAsync(EVM_WALLET_ESTIMATE_TIMEOUT_MS);

    await expect(preparedPromise).resolves.toEqual({ ...tx, gas: '240000' });
    expect(publicReadClientMock.estimateGas).toHaveBeenCalledOnce();
    vi.useRealTimers();
  });

  it('does not hide deterministic contract reverts behind another RPC', async () => {
    selectedReadClientMock.estimateGas.mockRejectedValueOnce(
      new Error('execution reverted: INSUFFICIENT_OUTPUT_AMOUNT'),
    );
    await expect(prepareEvmTransactionForSubmission(
      createWallet(),
      tx,
    )).rejects.toThrow(/execution reverted/);
    expect(publicReadClientMock.estimateGas).not.toHaveBeenCalled();
  });

  it('rechecks a reasonless wallet revert through the public RPC', async () => {
    const emptyRevert = Object.assign(new Error('execution reverted'), { data: '0x' });
    selectedReadClientMock.estimateGas.mockRejectedValueOnce(emptyRevert);
    publicReadClientMock.estimateGas.mockResolvedValueOnce(200_000n);

    const prepared = await prepareEvmTransactionForSubmission(createWallet(), tx);

    expect(prepared.gas).toBe('240000');
    expect(publicReadClientMock.estimateGas).toHaveBeenCalledOnce();
  });

  it('does not recheck a wallet revert that includes non-empty revert data', async () => {
    const revertWithData = Object.assign(new Error('execution reverted'), { data: '0xdeadbeef' });
    selectedReadClientMock.estimateGas.mockRejectedValueOnce(revertWithData);

    await expect(prepareEvmTransactionForSubmission(createWallet(), tx))
      .rejects.toThrow(/execution reverted/);
    expect(publicReadClientMock.estimateGas).not.toHaveBeenCalled();
  });

  it('uses an explicit calldata fallback only for the configured custom error selector', async () => {
    const selector = toFunctionSelector('AutoFinalizeAborted()');
    const customError = new Error('execution reverted') as Error & { raw: string };
    customError.raw = selector;
    selectedReadClientMock.estimateGas
      .mockRejectedValueOnce(customError)
      .mockResolvedValueOnce(100_000n);
    const prepared = await prepareEvmTransactionForSubmission(
      createWallet(),
      {
        ...tx,
        estimateGasFallback: {
          onRevertSelector: selector,
          data: '0x5678',
        },
      },
    );

    expect(selectedReadClientMock.estimateGas).toHaveBeenCalledTimes(2);
    expect(prepared.data).toBe('0x5678');
    expect(prepared.gas).toBe('120000');
    expect(prepared.estimateGasFallback).toBeUndefined();
  });

  it('recognizes raw revert data nested by an RPC error wrapper', async () => {
    const selector = toFunctionSelector('AutoFinalizeAborted()');
    const customError = new Error('execution reverted') as Error & { cause: { data: { data: string } } };
    customError.cause = { data: { data: `${selector}00` } };
    selectedReadClientMock.estimateGas
      .mockRejectedValueOnce(customError)
      .mockResolvedValueOnce(100_000n);

    const prepared = await prepareEvmTransactionForSubmission(createWallet(), {
      ...tx,
      estimateGasFallback: { onRevertSelector: selector, data: '0x5678' },
    });

    expect(prepared.data).toBe('0x5678');
  });

  it('does not use an explicit calldata fallback for any other revert', async () => {
    const expectedSelector = toFunctionSelector('AutoFinalizeAborted()');
    const otherSelector = toFunctionSelector('Unauthorized()');
    const otherError = new Error('execution reverted') as Error & { data: string };
    otherError.data = otherSelector;
    selectedReadClientMock.estimateGas.mockRejectedValueOnce(otherError);

    await expect(prepareEvmTransactionForSubmission(
      createWallet(),
      {
        ...tx,
        estimateGasFallback: {
          onRevertSelector: expectedSelector,
          data: '0x5678',
        },
      },
    )).rejects.toThrow(/execution reverted/);
    expect(selectedReadClientMock.estimateGas).toHaveBeenCalledOnce();
  });
});
