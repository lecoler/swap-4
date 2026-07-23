import { describe, expect, it } from 'vitest';
import { submitLiquidityTx, submitLiquidityTxWithApprovals } from '../../src/ecosystems/evm/features/liquidity/liquidity-transactions';
import type { LiquidityTxPlan } from '../../src/ecosystems/evm/features/liquidity/types';
import type { Eip1193Provider, WalletState } from '../../src/ecosystems/evm/domains/wallet/wallet-types';

function walletWithProvider(provider: Eip1193Provider): WalletState {
  return {
    provider,
    walletId: 'metamask',
    account: '0x1111111111111111111111111111111111111111',
    chainId: 56,
  };
}

function baseWalletWithProvider(provider: Eip1193Provider): WalletState {
  return { ...walletWithProvider(provider), chainId: 8453 };
}

describe('liquidity transactions', () => {
  it('applies gas overrides to a liquidity transaction', async () => {
    const sent: unknown[] = [];
    const provider: Eip1193Provider = {
      request: async <T = unknown>({ method, params }: { method: string; params?: unknown[] | Record<string, unknown> }) => {
        if (method === 'eth_chainId') return '0x38' as T;
        if (method === 'eth_sendTransaction') {
          sent.push(Array.isArray(params) ? params[0] : params);
          return `0x${'a'.repeat(64)}` as T;
        }
        return null as T;
      },
    };
    const tx: LiquidityTxPlan = {
      to: '0x2222222222222222222222222222222222222222',
      data: '0x1234',
      value: 1n,
      maxFeePerGas: '2',
      maxPriorityFeePerGas: '1',
      description: 'add liquidity',
    };

    await expect(submitLiquidityTx(walletWithProvider(provider), tx, { gasOverrides: { gasPrice: '6000000000' } })).resolves.toBe(
      `0x${'a'.repeat(64)}`,
    );

    expect(sent[0]).toMatchObject({
      to: tx.to,
      data: tx.data,
      value: '0x1',
      gasPrice: '0x165a0bc00',
    });
    expect(sent[0]).not.toHaveProperty('maxFeePerGas');
    expect(sent[0]).not.toHaveProperty('maxPriorityFeePerGas');
  });

  it('normalizes liquidity wallet transaction results that wrap the hash in an object', async () => {
    const provider: Eip1193Provider = {
      request: async <T = unknown>({ method }: { method: string }) => {
        if (method === 'eth_chainId') return '0x38' as T;
        if (method === 'eth_sendTransaction') return { transactionHash: `0x${'c'.repeat(64)}` } as T;
        return null as T;
      },
    };
    const tx: LiquidityTxPlan = {
      to: '0x3333333333333333333333333333333333333333',
      data: '0xabcd',
      description: 'add liquidity',
    };

    await expect(submitLiquidityTx(walletWithProvider(provider), tx)).resolves.toBe(`0x${'c'.repeat(64)}`);
  });

  it('estimates and buffers gas for Base liquidity contract calls', async () => {
    const sent: unknown[] = [];
    const provider: Eip1193Provider = {
      request: async <T = unknown>({ method, params }: { method: string; params?: unknown[] | Record<string, unknown> }) => {
        if (method === 'eth_chainId') return '0x2105' as T;
        if (method === 'eth_estimateGas') return '0x30d40' as T;
        if (method === 'eth_sendTransaction') {
          sent.push(Array.isArray(params) ? params[0] : params);
          return `0x${'d'.repeat(64)}` as T;
        }
        return null as T;
      },
    };
    const tx: LiquidityTxPlan = {
      to: '0x3333333333333333333333333333333333333333',
      data: '0xabcd',
      description: 'add V3 liquidity',
    };

    await expect(submitLiquidityTx(baseWalletWithProvider(provider), tx)).resolves.toBe(`0x${'d'.repeat(64)}`);

    expect(sent[0]).toMatchObject({ gas: '0x3a980' });
  });

  it('passes gas overrides through the approval wrapper when no approvals are needed', async () => {
    const sent: unknown[] = [];
    const provider: Eip1193Provider = {
      request: async <T = unknown>({ method, params }: { method: string; params?: unknown[] | Record<string, unknown> }) => {
        if (method === 'eth_chainId') return '0x38' as T;
        if (method === 'eth_sendTransaction') {
          sent.push(Array.isArray(params) ? params[0] : params);
          return `0x${'b'.repeat(64)}` as T;
        }
        return null as T;
      },
    };
    const tx: LiquidityTxPlan = {
      to: '0x3333333333333333333333333333333333333333',
      data: '0xabcd',
      description: 'remove liquidity',
    };

    await expect(
      submitLiquidityTxWithApprovals(walletWithProvider(provider), tx, [], { gasOverrides: { gasPrice: '7000000000' } }),
    ).resolves.toEqual({ approveHashes: [], txHash: `0x${'b'.repeat(64)}` });

    expect(sent[0]).toMatchObject({ gasPrice: '0x1a13b8600' });
  });
});
