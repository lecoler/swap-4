import { describe, expect, it } from 'vitest';
import {
  resolveLiquidityGasOverrides,
  submitLiquidityTx,
  submitLiquidityTxWithApprovals,
} from '../../src/ecosystems/evm/features/liquidity/liquidity-transactions';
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

function arbitrumWalletWithProvider(provider: Eip1193Provider): WalletState {
  return { ...walletWithProvider(provider), chainId: 42161 };
}

function pgpWalletWithProvider(provider: Eip1193Provider): WalletState {
  return {
    ...walletWithProvider(provider),
    walletId: 'tokenpocket',
    chainId: 860621,
  };
}

describe('liquidity transactions', () => {
  it('resolves a fresh default gas price for the next liquidity wallet request', async () => {
    let refreshCount = 0;

    await expect(resolveLiquidityGasOverrides({
      refreshGasPriceWei: async () => {
        refreshCount += 1;
        return '21000000';
      },
    })).resolves.toEqual({ gasPrice: '21000000' });

    expect(refreshCount).toBe(1);
  });

  it('applies gas overrides to a liquidity transaction', async () => {
    const sent: unknown[] = [];
    const provider: Eip1193Provider = {
      request: async <T = unknown>({ method, params }: { method: string; params?: unknown[] | Record<string, unknown> }) => {
        if (method === 'eth_chainId') return '0x38' as T;
        if (method === 'eth_estimateGas') return '0x186a0' as T;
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
        if (method === 'eth_estimateGas') return '0x186a0' as T;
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

  it('estimates and buffers BSC liquidity contract gas instead of submitting an unsafe 21000 limit', async () => {
    const estimated: unknown[] = [];
    const sent: unknown[] = [];
    const provider: Eip1193Provider = {
      request: async <T = unknown>({ method, params }: { method: string; params?: unknown[] | Record<string, unknown> }) => {
        if (method === 'eth_chainId') return '0x38' as T;
        if (method === 'eth_estimateGas') {
          estimated.push(Array.isArray(params) ? params[0] : params);
          return '0x186a0' as T;
        }
        if (method === 'eth_sendTransaction') {
          sent.push(Array.isArray(params) ? params[0] : params);
          return `0x${'9'.repeat(64)}` as T;
        }
        return null as T;
      },
    };
    const tx: LiquidityTxPlan = {
      to: '0x3333333333333333333333333333333333333333',
      data: '0xabcd',
      gas: '21000',
      description: 'remove PancakeSwap V2 liquidity',
    };

    await expect(submitLiquidityTx(walletWithProvider(provider), tx)).resolves.toBe(`0x${'9'.repeat(64)}`);

    expect(estimated).toEqual([
      expect.objectContaining({
        from: '0x1111111111111111111111111111111111111111',
        to: tx.to,
        data: tx.data,
      }),
    ]);
    expect(sent[0]).toMatchObject({ gas: '0x1d4c0' });
    expect(sent[0]).not.toMatchObject({ gas: '0x5208' });
  });

  it('sends PGP liquidity submissions with the complete Type-0 legacy fee shape', async () => {
    const sent: unknown[] = [];
    const provider: Eip1193Provider = {
      request: async <T = unknown>({ method, params }: { method: string; params?: unknown[] | Record<string, unknown> }) => {
        if (method === 'eth_chainId') return '0xd21cd' as T;
        if (method === 'eth_sendTransaction') {
          sent.push(Array.isArray(params) ? params[0] : params);
          return `0x${'f'.repeat(64)}` as T;
        }
        return null as T;
      },
    };
    const tx: LiquidityTxPlan = {
      to: '0x3333333333333333333333333333333333333333',
      data: '0xabcd',
      value: 1n,
      gas: '240000',
      maxFeePerGas: '30000000000',
      maxPriorityFeePerGas: '1000000000',
      description: 'add PGP liquidity',
    };

    await expect(submitLiquidityTx(pgpWalletWithProvider(provider), tx, {
      gasOverrides: { gasPrice: '25000000000' },
    })).resolves.toBe(`0x${'f'.repeat(64)}`);

    expect(sent[0]).toMatchObject({
      chainId: '0xd21cd',
      type: '0x0',
      gas: '0x3a980',
      gasPrice: '0x5d21dba00',
      selectedGas: expect.objectContaining({
        level: 'normal',
        gasPrice: '0x5d21dba00',
        gasLimit: '0x3a980',
      }),
    });
    expect(sent[0]).not.toHaveProperty('maxFeePerGas');
    expect(sent[0]).not.toHaveProperty('maxPriorityFeePerGas');
    expect(sent[0]).not.toHaveProperty('accessList');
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

  it('refreshes default gas and retries once when an Arbitrum base fee overtakes the snapshot', async () => {
    const sent: unknown[] = [];
    const estimated: unknown[] = [];
    const provider: Eip1193Provider = {
      request: async <T = unknown>({ method, params }: { method: string; params?: unknown[] | Record<string, unknown> }) => {
        if (method === 'eth_chainId') return '0xa4b1' as T;
        if (method === 'eth_estimateGas') {
          const request = Array.isArray(params) ? params[0] : params;
          estimated.push(request);
          if (refreshIndex === 1) {
            throw new Error(
              'max fee per gas less than block base fee: maxFeePerGas: 20140000 baseFee: 20540000',
            );
          }
          return '0x30d40' as T;
        }
        if (method === 'eth_sendTransaction') {
          sent.push(Array.isArray(params) ? params[0] : params);
          return `0x${'e'.repeat(64)}` as T;
        }
        return null as T;
      },
    };
    const refreshedGasPrices = ['20140000', '21000000'];
    let refreshIndex = 0;
    const tx: LiquidityTxPlan = {
      to: '0x3333333333333333333333333333333333333333',
      data: '0xabcd',
      description: 'approve liquidity token',
    };

    await expect(submitLiquidityTx(arbitrumWalletWithProvider(provider), tx, {
      refreshGasPriceWei: async () => refreshedGasPrices[refreshIndex++],
    })).resolves.toBe(`0x${'e'.repeat(64)}`);

    expect(refreshIndex).toBe(2);
    expect(estimated[0]).toMatchObject({ gasPrice: '0x1334fe0' });
    expect(estimated[estimated.length - 1]).toMatchObject({ gasPrice: '0x1406f40' });
    expect(sent[0]).toMatchObject({
      gasPrice: '0x1406f40',
      gas: '0x3a980',
    });
  });

  it('passes gas overrides through the approval wrapper when no approvals are needed', async () => {
    const sent: unknown[] = [];
    const provider: Eip1193Provider = {
      request: async <T = unknown>({ method, params }: { method: string; params?: unknown[] | Record<string, unknown> }) => {
        if (method === 'eth_chainId') return '0x38' as T;
        if (method === 'eth_estimateGas') return '0x186a0' as T;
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
