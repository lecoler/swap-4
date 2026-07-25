import { describe, expect, it } from 'vitest';
import { sendAtomicBatch, supportsAtomicBatch } from '../../src/ecosystems/evm/domains/wallet/eip5792';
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

describe('EIP-5792 wallet calls', () => {
  it('detects supported atomic batch capability for the current chain', async () => {
    const calls: unknown[] = [];
    const provider: Eip1193Provider = {
      request: async <T = unknown>(args: { method: string; params?: unknown[] | Record<string, unknown> }) => {
        calls.push(args);
        return {
          '0x38': {
            atomic: { status: 'supported' },
          },
        } as T;
      },
    };

    await expect(supportsAtomicBatch(walletWithProvider(provider))).resolves.toBe(true);
    expect(calls).toContainEqual({
      method: 'wallet_getCapabilities',
      params: ['0x1111111111111111111111111111111111111111', ['0x38']],
    });
  });

  it('treats ready atomic capability as batch-capable', async () => {
    const provider: Eip1193Provider = {
      request: async <T = unknown>() =>
        ({
          '0x38': {
            atomic: { status: 'ready' },
          },
        }) as T,
    };

    await expect(supportsAtomicBatch(walletWithProvider(provider))).resolves.toBe(true);
  });

  it('returns false when wallet capability is missing or unsupported', async () => {
    const provider: Eip1193Provider = {
      request: async <T = unknown>() =>
        ({
          '0x38': {
            atomic: { status: 'unsupported' },
          },
        }) as T,
    };

    await expect(supportsAtomicBatch(walletWithProvider(provider))).resolves.toBe(false);
  });

  it('does not expose EIP-5792 batching on the legacy-only PGP chain', async () => {
    const provider: Eip1193Provider = {
      request: async () => {
        throw new Error('PGP must not query wallet batch capabilities');
      },
    };

    await expect(supportsAtomicBatch(pgpWalletWithProvider(provider))).resolves.toBe(false);
    await expect(sendAtomicBatch(
      pgpWalletWithProvider(provider),
      [{ to: '0x2222222222222222222222222222222222222222', data: '0x1234' }],
    )).rejects.toThrow('LEGACY_CHAIN_ATOMIC_BATCH_UNSUPPORTED');
  });

  it('sends approve and swap payloads with wallet_sendCalls atomically', async () => {
    const calls: unknown[] = [];
    const provider: Eip1193Provider = {
      request: async <T = unknown>(args: { method: string; params?: unknown[] | Record<string, unknown> }) => {
        calls.push(args);
        const { method } = args;
        if (method === 'wallet_sendCalls') return { id: 'batch_1' } as T;
        if (method === 'wallet_getCallsStatus') {
          return {
            status: 200,
            receipts: [{ transactionHash: `0x${'a'.repeat(64)}` }],
          } as T;
        }
        return null as T;
      },
    };
    const result = await sendAtomicBatch(
      walletWithProvider(provider),
      [
        {
          to: '0x2222222222222222222222222222222222222222',
          data: '0x1234',
          gas: '21000',
          gasPrice: '6000000000',
          maxFeePerGas: '3000000000',
          maxPriorityFeePerGas: '1000000000',
        },
        { to: '0x3333333333333333333333333333333333333333', data: '0x5678', value: '16', gasPrice: '6000000000' },
      ],
      { attempts: 1 },
    );

    expect(calls).toContainEqual({
      method: 'wallet_sendCalls',
      params: [
        {
          version: '2.0.0',
          from: '0x1111111111111111111111111111111111111111',
          chainId: '0x38',
          atomicRequired: true,
          calls: [
            {
              to: '0x2222222222222222222222222222222222222222',
              data: '0x1234',
              maxFeePerGas: '0xb2d05e00',
              maxPriorityFeePerGas: '0x3b9aca00',
            },
            { to: '0x3333333333333333333333333333333333333333', data: '0x5678', value: '0x10', gasPrice: '0x165a0bc00' },
          ],
        },
      ],
    });
    expect(result).toEqual({ batchId: 'batch_1', txHash: `0x${'a'.repeat(64)}` });
  });
});
