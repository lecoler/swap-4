import { describe, expect, it } from 'vitest';
import { submitAtomicBatchIfAvailable } from '../../src/ecosystems/evm/domains/wallet/tx-batch';
import type { Eip1193Provider, WalletState } from '../../src/ecosystems/evm/domains/wallet/wallet-types';

function walletWithProvider(provider: Eip1193Provider): WalletState {
  return {
    provider,
    walletId: 'metamask',
    account: '0x1111111111111111111111111111111111111111',
    chainId: 56,
  };
}

function pgpWalletWithProvider(provider: Eip1193Provider): WalletState {
  return {
    ...walletWithProvider(provider),
    walletId: 'tokenpocket',
    chainId: 860621,
  };
}

describe('tx-batch', () => {
  it('submits bigint-valued txs through EIP-5792 when capability is supported', async () => {
    const calls: Array<{ method: string; params?: unknown[] }> = [];
    const provider: Eip1193Provider = {
      request: async <T = unknown>({ method, params }: { method: string; params?: unknown[] }) => {
        calls.push({ method, params });
        if (method === 'wallet_getCapabilities') {
          return { '0x38': { atomic: { status: 'supported' } } } as T;
        }
        if (method === 'wallet_sendCalls') return { id: 'batch_1' } as T;
        if (method === 'wallet_getCallsStatus') {
          return {
            status: 200,
            receipts: [{ transactionHash: `0x${'b'.repeat(64)}` }],
          } as T;
        }
        return null as T;
      },
    };

    await expect(
      submitAtomicBatchIfAvailable(walletWithProvider(provider), [
        {
          to: '0x2222222222222222222222222222222222222222',
          data: '0x1234',
          value: 1n,
          maxFeePerGas: '2',
        },
      ], { gasOverrides: { gasPrice: '6000000000' } }),
    ).resolves.toEqual({
      submitted: true,
      batchSupported: true,
      batchId: 'batch_1',
      txHash: `0x${'b'.repeat(64)}`,
    });

    const sendCalls = calls.find((item) => item.method === 'wallet_sendCalls');
    expect(sendCalls?.params?.[0]).toMatchObject({
      calls: [
        {
          to: '0x2222222222222222222222222222222222222222',
          data: '0x1234',
          value: '0x1',
          gasPrice: '0x165a0bc00',
        },
      ],
    });
  });

  it('can be disabled from the shared entry point', async () => {
    const provider: Eip1193Provider = {
      request: async () => {
        throw new Error('should not request wallet');
      },
    };

    await expect(
      submitAtomicBatchIfAvailable(
        walletWithProvider(provider),
        [{ to: '0x2222222222222222222222222222222222222222', data: '0x1234' }],
        { allowBatch: false },
      ),
    ).resolves.toEqual({ submitted: false, batchSupported: false });
  });

  it('always disables batching for the legacy-only PGP chain', async () => {
    const provider: Eip1193Provider = {
      request: async () => {
        throw new Error('PGP must not call wallet batch APIs');
      },
    };

    await expect(
      submitAtomicBatchIfAvailable(
        pgpWalletWithProvider(provider),
        [{ to: '0x2222222222222222222222222222222222222222', data: '0x1234' }],
        { skipSupportCheck: true },
      ),
    ).resolves.toEqual({ submitted: false, batchSupported: false });
  });
});
