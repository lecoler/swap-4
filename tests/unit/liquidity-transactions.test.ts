import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  resolveLiquidityGasOverrides,
  submitLiquidityTx,
  submitLiquidityTxWithApprovals,
} from '../../src/ecosystems/evm/features/liquidity/liquidity-transactions';
import type { LiquidityTxPlan } from '../../src/ecosystems/evm/features/liquidity/types';
import type { Eip1193Provider, WalletState } from '../../src/ecosystems/evm/domains/wallet/wallet-types';

const estimateGasMock = vi.hoisted(() => vi.fn());
vi.mock('../../src/ecosystems/evm/domains/rpc/public-read-client', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../src/ecosystems/evm/domains/rpc/public-read-client')>(),
  createPublicEstimateGasClient: vi.fn(() => ({ estimateGas: estimateGasMock })),
}));

const LIQUIDITY_CONTRACT_ACTIONS = [
  'ERC-20 approval',
  'V2 add liquidity',
  'V3 mint liquidity',
  'V3 increase liquidity',
  'V2 remove liquidity',
  'V3 decrease liquidity',
  'V3 collect yield',
  'V3 burn empty position',
] as const;

const NON_LEGACY_EVM_LIQUIDITY_CHAINS = [
  { name: 'BSC', chainId: 56, chainHex: '0x38' },
  { name: 'Base', chainId: 8453, chainHex: '0x2105' },
  { name: 'Ethereum', chainId: 1, chainHex: '0x1' },
  { name: 'Arbitrum One', chainId: 42161, chainHex: '0xa4b1' },
  { name: 'X Layer', chainId: 196, chainHex: '0xc4' },
  { name: 'Robinhood', chainId: 4663, chainHex: '0x1237' },
] as const;

function createEstimatingProvider(chainHex: `0x${string}`, estimatedGas = '0x186a0') {
  const estimated: unknown[] = [];
  const sent: unknown[] = [];
  estimateGasMock.mockImplementation(async (request) => {
    estimated.push(request);
    return BigInt(estimatedGas);
  });
  const provider: Eip1193Provider = {
    request: async <T = unknown>({ method, params }: { method: string; params?: unknown[] | Record<string, unknown> }) => {
      if (method === 'eth_chainId') return chainHex as T;
      if (method === 'eth_estimateGas') throw new Error('Gas estimation must use the built-in RPC');
      if (method === 'eth_sendTransaction') {
        sent.push(Array.isArray(params) ? params[0] : params);
        return `0x${'9'.repeat(64)}` as T;
      }
      return null as T;
    },
  };
  return { estimated, provider, sent };
}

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
  beforeEach(() => {
    estimateGasMock.mockReset().mockResolvedValue(100_000n);
  });

  it('checks the current form after refreshing gas instead of requesting an obsolete transaction', async () => {
    const { provider, sent, estimated } = createEstimatingProvider('0x38');
    let current = true;
    await expect(submitLiquidityTx(walletWithProvider(provider), {
      to: '0x3333333333333333333333333333333333333333', data: '0xabcd', description: 'V3 mint',
    }, {
      refreshGasPriceWei: async () => { current = false; return '1000000000'; },
      assertBeforeWalletRequest: () => { if (!current) throw new Error('changed liquidity range'); },
    })).rejects.toThrow('changed liquidity range');
    expect(estimated).toHaveLength(0);
    expect(sent).toHaveLength(0);
  });

  it.each([
    { chainId: 56, chainHex: '0x38' as const },
    { chainId: 860621, chainHex: '0xd21cd' as const },
  ])('checks the current form again after gas estimation on chain $chainId', async ({ chainId, chainHex }) => {
    const { provider, sent, estimated } = createEstimatingProvider(chainHex);
    let current = true;
    estimateGasMock.mockImplementationOnce(async (request) => {
      estimated.push(request);
      current = false;
      return 100_000n;
    });
    await expect(submitLiquidityTx({ ...walletWithProvider(provider), chainId }, {
      to: '0x3333333333333333333333333333333333333333', data: '0xabcd', description: 'V3 mint',
    }, {
      gasOverrides: { gasPrice: '1000000000' },
      assertBeforeWalletRequest: () => { if (!current) throw new Error('changed liquidity range'); },
    })).rejects.toThrow('changed liquidity range');
    expect(estimated).toHaveLength(1);
    expect(sent).toHaveLength(0);
  });

  it('keeps all liquidity actions on the shared gas-aware submission boundary', () => {
    const source = readFileSync(resolve(
      process.cwd(),
      'src/ecosystems/evm/features/liquidity/page/liquidity-action-runtime.ts',
    ), 'utf8');

    expect(source).not.toContain('eth_sendTransaction');
    expect(source).not.toContain('.sendTransaction(');
    expect(source).toContain('submitLiquidityApprovalTxs');
    expect(source).toContain('submitLiquidityTxWithApprovals');
    expect(source).toContain('submitLiquidityTxWithApprovalsAndWait');
    expect(source).toContain('submitLiquidityTx');
  });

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
        if (method === 'eth_estimateGas') throw new Error('Gas estimation must use the built-in RPC');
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
        if (method === 'eth_estimateGas') throw new Error('Gas estimation must use the built-in RPC');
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

  it.each(LIQUIDITY_CONTRACT_ACTIONS)(
    'estimates and buffers BSC %s gas instead of submitting an unsafe 21000 limit',
    async (description) => {
      const { estimated, provider, sent } = createEstimatingProvider('0x38');
      const tx: LiquidityTxPlan = {
        to: '0x3333333333333333333333333333333333333333',
        data: '0xabcd',
        gas: '21000',
        description,
      };

      await expect(submitLiquidityTx(walletWithProvider(provider), tx)).resolves.toBe(`0x${'9'.repeat(64)}`);

      expect(estimated).toEqual([
        expect.objectContaining({
          account: '0x1111111111111111111111111111111111111111',
          to: tx.to,
          data: tx.data,
        }),
      ]);
      expect(sent[0]).toMatchObject({ gas: '0x1d4c0' });
      expect(sent[0]).not.toMatchObject({ gas: '0x5208' });
    },
  );

  it.each(NON_LEGACY_EVM_LIQUIDITY_CHAINS)(
    'enforces the buffered contract gas policy on $name liquidity calls',
    async ({ chainId, chainHex }) => {
      const { estimated, provider, sent } = createEstimatingProvider(chainHex);
      const tx: LiquidityTxPlan = {
        to: '0x3333333333333333333333333333333333333333',
        data: '0xabcd',
        gasLimit: '21000',
        description: 'liquidity contract action',
      };

      await expect(submitLiquidityTx({
        ...walletWithProvider(provider),
        chainId,
      }, tx)).resolves.toBe(`0x${'9'.repeat(64)}`);

      expect(estimated).toHaveLength(1);
      expect(sent[0]).toMatchObject({ gas: '0x1d4c0' });
      expect(sent[0]).not.toMatchObject({ gas: '0x5208' });
    },
  );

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

  it('re-estimates an unsafe 21000 limit before a PGP Type-0 liquidity submission', async () => {
    const { estimated, provider, sent } = createEstimatingProvider('0xd21cd');
    const tx: LiquidityTxPlan = {
      to: '0x3333333333333333333333333333333333333333',
      data: '0xabcd',
      gas: '21000',
      description: 'PGP liquidity contract action',
    };

    await expect(submitLiquidityTx(pgpWalletWithProvider(provider), tx, {
      gasOverrides: { gasPrice: '25000000000' },
    })).resolves.toBe(`0x${'9'.repeat(64)}`);

    expect(estimated).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      type: '0x0',
      gas: '0x1d4c0',
      selectedGas: expect.objectContaining({ gasLimit: '0x1d4c0' }),
    });
    expect(sent[0]).not.toMatchObject({ gas: '0x5208' });
  });

  it('estimates and buffers gas for Base liquidity contract calls', async () => {
    estimateGasMock.mockResolvedValueOnce(200_000n);
    const sent: unknown[] = [];
    const provider: Eip1193Provider = {
      request: async <T = unknown>({ method, params }: { method: string; params?: unknown[] | Record<string, unknown> }) => {
        if (method === 'eth_chainId') return '0x2105' as T;
        if (method === 'eth_estimateGas') throw new Error('Gas estimation must use the built-in RPC');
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

  it('surfaces an Arbitrum gas estimate failure without refreshing and retrying', async () => {
    const sent: unknown[] = [];
    const estimated: unknown[] = [];
    estimateGasMock.mockImplementationOnce(async (request) => {
      estimated.push(request);
      throw new Error('max fee per gas less than block base fee: maxFeePerGas: 20140000 baseFee: 20540000');
    });
    const provider: Eip1193Provider = {
      request: async <T = unknown>({ method, params }: { method: string; params?: unknown[] | Record<string, unknown> }) => {
        if (method === 'eth_chainId') return '0xa4b1' as T;
        if (method === 'eth_estimateGas') throw new Error('Gas estimation must use the built-in RPC');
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
    })).rejects.toThrow('max fee per gas less than block base fee');

    expect(refreshIndex).toBe(1);
    expect(estimated).toHaveLength(1);
    expect(estimated[0]).toMatchObject({ gasPrice: 20_140_000n });
    expect(sent).toEqual([]);
  });

  it('passes gas overrides through the approval wrapper when no approvals are needed', async () => {
    const sent: unknown[] = [];
    const provider: Eip1193Provider = {
      request: async <T = unknown>({ method, params }: { method: string; params?: unknown[] | Record<string, unknown> }) => {
        if (method === 'eth_chainId') return '0x38' as T;
        if (method === 'eth_estimateGas') throw new Error('Gas estimation must use the built-in RPC');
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
      submitLiquidityTxWithApprovals(walletWithProvider(provider), tx, [], 'unlimited', { gasOverrides: { gasPrice: '7000000000' } }),
    ).resolves.toEqual({ approveHashes: [], txHash: `0x${'b'.repeat(64)}` });

    expect(sent[0]).toMatchObject({ gasPrice: '0x1a13b8600' });
  });
});
