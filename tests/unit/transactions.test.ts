import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FinalQuote } from '../../src/ecosystems/evm/domains/trading/types';
import { submitApproveTx, submitBatchedFinalQuote, submitSwapTx, waitForSubmittedTxReceipt } from '../../src/ecosystems/evm/domains/wallet/transactions';
import type { Eip1193Provider, WalletState } from '../../src/ecosystems/evm/domains/wallet/wallet-types';

const publicReadClientMock = vi.hoisted(() => ({
  estimateGas: vi.fn(),
  request: vi.fn(),
  waitForTransactionReceipt: vi.fn(),
}));

vi.mock('../../src/ecosystems/evm/domains/rpc/public-read-client', () => ({
  createPublicReadClient: vi.fn(() => publicReadClientMock),
  createPublicEstimateGasClient: vi.fn(() => publicReadClientMock),
}));

describe('wallet transactions', () => {
  beforeEach(() => {
    publicReadClientMock.estimateGas.mockReset().mockResolvedValue(100_000n);
  });

  it('waits for approval confirmation before returning the approve hash', async () => {
    const order: string[] = [];
    const provider: Eip1193Provider = {
      request: async <T = unknown>({ method }: { method: string }) => {
        if (method === 'eth_chainId') return '0x38' as T;
        if (method === 'eth_estimateGas') throw new Error('Gas estimation must use the built-in RPC');
        if (method === 'eth_sendTransaction') {
          order.push('send');
          return `0x${'a'.repeat(64)}` as T;
        }
        return null as T;
      },
    };
    const wallet: WalletState = {
      provider,
      walletId: 'metamask',
      account: '0x1111111111111111111111111111111111111111',
      chainId: 56,
    };
    const quote: FinalQuote = {
      finalQuoteId: 'fq',
      needApprove: true,
      approveTx: {
        to: '0x2222222222222222222222222222222222222222',
        data: '0x1234',
      },
      swapTx: {
        to: '0x3333333333333333333333333333333333333333',
        data: '0x5678',
      },
    };

    await expect(submitApproveTx(wallet, quote, async () => {
      order.push('wait');
    })).resolves.toBe(`0x${'a'.repeat(64)}`);

    expect(order).toEqual(['send', 'wait']);
  });

  it('can submit approve and swap as separate steps', async () => {
    const sent: unknown[] = [];
    const provider: Eip1193Provider = {
      request: async <T = unknown>({ method, params }: { method: string; params?: unknown[] | Record<string, unknown> }) => {
        if (method === 'eth_chainId') return '0x38' as T;
        if (method === 'eth_estimateGas') throw new Error('Gas estimation must use the built-in RPC');
        if (method === 'eth_sendTransaction') {
          sent.push(Array.isArray(params) ? params[0] : params);
          return `0x${String(sent.length).repeat(64)}` as T;
        }
        return null as T;
      },
    };
    const wallet: WalletState = {
      provider,
      walletId: 'metamask',
      account: '0x1111111111111111111111111111111111111111',
      chainId: 56,
    };
    const quote: FinalQuote = {
      finalQuoteId: 'fq',
      needApprove: true,
      approveTx: {
        to: '0x2222222222222222222222222222222222222222',
        data: '0x1234',
      },
      swapTx: {
        to: '0x3333333333333333333333333333333333333333',
        data: '0x5678',
      },
    };

    await expect(submitApproveTx(wallet, quote, async () => undefined)).resolves.toBe(`0x${'1'.repeat(64)}`);
    await expect(submitSwapTx(wallet, quote)).resolves.toBe(`0x${'2'.repeat(64)}`);
    expect(sent).toHaveLength(2);
  });

  it('only marks swap submission when the wallet request is about to open', async () => {
    const order: string[] = [];
    publicReadClientMock.estimateGas.mockImplementationOnce(async () => {
      order.push('estimate');
      return 100_000n;
    });
    const provider: Eip1193Provider = {
      request: async <T = unknown>({ method }: { method: string }) => {
        if (method === 'eth_chainId') return '0x38' as T;
        if (method === 'eth_estimateGas') throw new Error('Gas estimation must use the built-in RPC');
        if (method === 'eth_sendTransaction') {
          order.push('send');
          return `0x${'7'.repeat(64)}` as T;
        }
        return null as T;
      },
    };
    const wallet: WalletState = {
      provider,
      walletId: 'metamask',
      account: '0x1111111111111111111111111111111111111111',
      chainId: 56,
    };
    const quote: FinalQuote = {
      finalQuoteId: 'wallet-request-phase',
      needApprove: false,
      swapTx: {
        to: '0x3333333333333333333333333333333333333333',
        data: '0x5678',
      },
    };

    await expect(submitSwapTx(wallet, quote, {
      onWalletRequest: () => order.push('wallet-request'),
    })).resolves.toBe(`0x${'7'.repeat(64)}`);

    expect(order).toEqual(['estimate', 'wallet-request', 'send']);
  });

  it('surfaces gas estimation failure without retrying alternate calldata', async () => {
    const sent: unknown[] = [];
    const estimatedData: unknown[] = [];
    publicReadClientMock.estimateGas.mockImplementationOnce(async (request) => {
      estimatedData.push(request.data);
      throw Object.assign(new Error('execution reverted'), { code: 3, data: '0xdeadbeef00' });
    });
    const provider: Eip1193Provider = {
      request: async <T = unknown>({ method, params }: { method: string; params?: unknown[] | Record<string, unknown> }) => {
        if (method === 'eth_chainId') return '0x38' as T;
        if (method === 'eth_estimateGas') throw new Error('Gas estimation must use the built-in RPC');
        if (method === 'eth_sendTransaction') {
          sent.push(Array.isArray(params) ? params[0] : params);
          return `0x${'4'.repeat(64)}` as T;
        }
        return null as T;
      },
    };
    const wallet: WalletState = {
      provider,
      walletId: 'metamask',
      account: '0x1111111111111111111111111111111111111111',
      chainId: 56,
    };
    const quote: FinalQuote = {
      finalQuoteId: 'legacy-fallback',
      needApprove: false,
      swapTx: {
        to: '0x3333333333333333333333333333333333333333',
        data: '0x1234',
      },
    };

    await expect(submitSwapTx(wallet, quote)).rejects.toThrow('execution reverted');
    expect(estimatedData).toEqual(['0x1234']);
    expect(sent).toEqual([]);
  });

  it('does not force an unsafe 21000 gas limit for contract swap calls', async () => {
    const sent: unknown[] = [];
    const provider: Eip1193Provider = {
      request: async <T = unknown>({ method, params }: { method: string; params?: unknown[] | Record<string, unknown> }) => {
        if (method === 'eth_chainId') return '0x38' as T;
        if (method === 'eth_estimateGas') throw new Error('Gas estimation must use the built-in RPC');
        if (method === 'eth_sendTransaction') {
          sent.push(Array.isArray(params) ? params[0] : params);
          return `0x${'3'.repeat(64)}` as T;
        }
        return null as T;
      },
    };
    const wallet: WalletState = {
      provider,
      walletId: 'metamask',
      account: '0x1111111111111111111111111111111111111111',
      chainId: 56,
    };
    const quote: FinalQuote = {
      finalQuoteId: 'fq',
      needApprove: false,
      swapTx: {
        to: '0x3333333333333333333333333333333333333333',
        data: '0x5678',
        gas: '21000',
      },
    };

    await expect(submitSwapTx(wallet, quote)).resolves.toBe(`0x${'3'.repeat(64)}`);

    expect(sent[0]).toMatchObject({
      to: '0x3333333333333333333333333333333333333333',
      data: '0x5678',
    });
    expect(sent[0]).toHaveProperty('gas', '0x1d4c0');
  });

  it('normalizes wallet transaction results that wrap the hash in an object', async () => {
    const provider: Eip1193Provider = {
      request: async <T = unknown>({ method }: { method: string }) => {
        if (method === 'eth_chainId') return '0x38' as T;
        if (method === 'eth_estimateGas') throw new Error('Gas estimation must use the built-in RPC');
        if (method === 'eth_sendTransaction') {
          return { hash: `0x${'c'.repeat(64)}` } as T;
        }
        return null as T;
      },
    };
    const wallet: WalletState = {
      provider,
      walletId: 'metamask',
      account: '0x1111111111111111111111111111111111111111',
      chainId: 56,
    };
    const quote: FinalQuote = {
      finalQuoteId: 'fq',
      needApprove: false,
      swapTx: {
        to: '0x3333333333333333333333333333333333333333',
        data: '0x5678',
      },
    };

    await expect(submitSwapTx(wallet, quote)).resolves.toBe(`0x${'c'.repeat(64)}`);
  });

  it('normalizes receipt polling and shares one public read across callers', async () => {
    const txHash = `0x${'d'.repeat(64)}` as const;
    const wallet: WalletState = { provider: { request: vi.fn() }, walletId: 'metamask',
      account: '0x1111111111111111111111111111111111111111', chainId: 56 };
    publicReadClientMock.request.mockReset().mockResolvedValue({ status: '0x1' });
    const first = waitForSubmittedTxReceipt(wallet, { hash: txHash });
    const second = waitForSubmittedTxReceipt(wallet, txHash);
    expect(await Promise.all([first, second])).toEqual([{ status: 'success' }, { status: 'success' }]);
    expect(publicReadClientMock.request).toHaveBeenCalledExactlyOnceWith({ method: 'eth_getTransactionReceipt', params: [txHash] });
    expect(wallet.provider.request).not.toHaveBeenCalled();
    publicReadClientMock.request.mockClear();
    await expect(waitForSubmittedTxReceipt(wallet, { code: -32000, message: 'intrinsic gas too low' })).rejects.toThrow('intrinsic gas too low');
    expect(publicReadClientMock.request).not.toHaveBeenCalled();
  });

  it('uses a delayed wallet fallback for a lagging public node and stops polling after receipt', async () => {
    vi.useFakeTimers();
    try {
      const txHash = `0x${'e'.repeat(64)}` as const;
      const request = vi.fn(async ({ method }: { method: string }) => method === 'eth_chainId' ? '0x38' : { status: '0x1' });
      const wallet = { provider: { request }, walletId: 'metamask', account: '0x1111111111111111111111111111111111111111', chainId: 56 } as WalletState;
      publicReadClientMock.request.mockReset().mockResolvedValue(null);
      const receiptPromise = waitForSubmittedTxReceipt(wallet, txHash);
      await vi.advanceTimersByTimeAsync(9_600);
      expect(request).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1_200);
      expect(await receiptPromise).toEqual({ status: 'success' });
      expect(request).toHaveBeenCalledTimes(2);
      const count = publicReadClientMock.request.mock.calls.length;
      await vi.advanceTimersByTimeAsync(20_000);
      expect(publicReadClientMock.request).toHaveBeenCalledTimes(count);
    } finally { vi.useRealTimers(); }
  });

  it('does not accept a fallback receipt from a wallet that has switched chains', async () => {
    vi.useFakeTimers();
    try {
      const request = vi.fn(async () => '0x1');
      const wallet = { provider: { request }, walletId: 'metamask', account: '0x1111111111111111111111111111111111111111', chainId: 56 } as WalletState;
      publicReadClientMock.request.mockReset().mockRejectedValueOnce(new Error('unavailable')).mockResolvedValue({ status: '0x0' });
      const receipt = waitForSubmittedTxReceipt(wallet, `0x${'f'.repeat(64)}`);
      await vi.advanceTimersByTimeAsync(1_200);
      expect(await receipt).toEqual({ status: 'reverted' });
      expect(request).toHaveBeenCalledExactlyOnceWith({ method: 'eth_chainId' });
    } finally { vi.useRealTimers(); }
  });

  it('bounds hung receipt providers without accumulating requests or declaring an onchain failure', async () => {
    vi.useFakeTimers();
    try {
      const request = vi.fn(() => new Promise(() => undefined));
      const wallet = { provider: { request }, walletId: 'metamask', account: '0x1111111111111111111111111111111111111111', chainId: 56 } as WalletState;
      publicReadClientMock.request.mockReset().mockImplementation(() => new Promise(() => undefined));
      const failed = expect(waitForSubmittedTxReceipt(wallet, `0x${'9'.repeat(64)}`)).rejects.toThrow('Receipt confirmation timed out');
      await vi.advanceTimersByTimeAsync(180_000);await failed;
      expect(publicReadClientMock.request).toHaveBeenCalledOnce();expect(request).toHaveBeenCalledOnce();
      await vi.advanceTimersByTimeAsync(20_000);
      expect(publicReadClientMock.request).toHaveBeenCalledOnce();expect(request).toHaveBeenCalledOnce();
    } finally { vi.useRealTimers(); }
  });

  it('applies gas overrides to approve and swap transactions', async () => {
    const sent: unknown[] = [];
    const provider: Eip1193Provider = {
      request: async <T = unknown>({ method, params }: { method: string; params?: unknown[] | Record<string, unknown> }) => {
        if (method === 'eth_chainId') return '0x38' as T;
        if (method === 'eth_estimateGas') throw new Error('Gas estimation must use the built-in RPC');
        if (method === 'eth_sendTransaction') {
          sent.push(Array.isArray(params) ? params[0] : params);
          return `0x${String(sent.length).repeat(64)}` as T;
        }
        return null as T;
      },
    };
    const wallet: WalletState = {
      provider,
      walletId: 'metamask',
      account: '0x1111111111111111111111111111111111111111',
      chainId: 56,
    };
    const quote: FinalQuote = {
      finalQuoteId: 'fq',
      needApprove: true,
      approveTx: {
        to: '0x2222222222222222222222222222222222222222',
        data: '0x1234',
        maxFeePerGas: '2',
        maxPriorityFeePerGas: '1',
      },
      swapTx: {
        to: '0x3333333333333333333333333333333333333333',
        data: '0x5678',
      },
    };

    await submitApproveTx(wallet, quote, async () => undefined, { gasOverrides: { gasPrice: '6000000000' } });
    await submitSwapTx(wallet, quote, { gasOverrides: { gasPrice: '6000000000' } });

    expect(sent).toEqual([
      expect.objectContaining({ gasPrice: '0x165a0bc00' }),
      expect.objectContaining({ gasPrice: '0x165a0bc00' }),
    ]);
    expect(sent[0]).not.toHaveProperty('maxFeePerGas');
    expect(sent[0]).not.toHaveProperty('maxPriorityFeePerGas');
  });

  it('sends PGP wallet submissions with the complete Type-0 legacy fee shape', async () => {
    const sent: unknown[] = [];
    const provider: Eip1193Provider = {
      request: async <T = unknown>({ method, params }: { method: string; params?: unknown[] | Record<string, unknown> }) => {
        if (method === 'eth_chainId') return '0xd21cd' as T;
        if (method === 'eth_estimateGas') throw new Error('Gas estimation must use the built-in RPC');
        if (method === 'eth_sendTransaction') {
          sent.push(Array.isArray(params) ? params[0] : params);
          return `0x${'e'.repeat(64)}` as T;
        }
        return null as T;
      },
    };
    const pgpWallet: WalletState = {
      provider,
      walletId: 'tokenpocket',
      account: '0x1111111111111111111111111111111111111111',
      chainId: 860621,
    };
    const quote: FinalQuote = {
      finalQuoteId: 'pgp-legacy',
      needApprove: false,
      swapTx: {
        to: '0x2222222222222222222222222222222222222222',
        data: '0x1234',
        value: '1000000000000000000',
        gas: '496034',
        gasPrice: '25000000000',
        maxFeePerGas: '30000000000',
        maxPriorityFeePerGas: '1000000000',
      },
    };

    await expect(submitSwapTx(pgpWallet, quote)).resolves.toBe(`0x${'e'.repeat(64)}`);

    expect(sent[0]).toMatchObject({
      from: pgpWallet.account,
      chainId: '0xd21cd',
      type: '0x0',
      to: quote.swapTx.to,
      data: quote.swapTx.data,
      value: '0xde0b6b3a7640000',
      gas: '0x791a2',
      gasPrice: '0x5d21dba00',
      selectedGas: expect.objectContaining({
        level: 'normal',
        gasPrice: '0x5d21dba00',
        gasLimit: '0x791a2',
      }),
    });
    expect(sent[0]).not.toHaveProperty('maxFeePerGas');
    expect(sent[0]).not.toHaveProperty('maxPriorityFeePerGas');
    expect(sent[0]).not.toHaveProperty('accessList');
    expect(sent[0]).toMatchObject({
      gasList: [
        expect.objectContaining({ level: 'slow', gasPrice: '0x5d21dba00' }),
        expect.objectContaining({ level: 'normal', gasPrice: '0x5d21dba00' }),
        expect.objectContaining({ level: 'fast', gasPrice: '0x5d21dba00' }),
        expect.objectContaining({ level: 'custom', gasPrice: '0x5d21dba00' }),
      ],
    });
  });

  it('keeps non-TokenPocket PGP requests on standard Type-0 fields', async () => {
    const sent: unknown[] = [];
    const provider: Eip1193Provider = {
      request: async <T = unknown>({ method, params }: { method: string; params?: unknown[] | Record<string, unknown> }) => {
        if (method === 'eth_chainId') return '0xd21cd' as T;
        if (method === 'eth_estimateGas') throw new Error('Gas estimation must use the built-in RPC');
        if (method === 'eth_sendTransaction') {
          sent.push(Array.isArray(params) ? params[0] : params);
          return `0x${'d'.repeat(64)}` as T;
        }
        return null as T;
      },
    };
    const pgpWallet: WalletState = {
      provider,
      walletId: 'metamask',
      account: '0x1111111111111111111111111111111111111111',
      chainId: 860621,
    };
    const quote: FinalQuote = {
      finalQuoteId: 'pgp-standard-legacy',
      needApprove: false,
      swapTx: {
        to: '0x2222222222222222222222222222222222222222',
        data: '0x1234',
        gas: '496034',
        gasPrice: '25000000000',
      },
    };

    await expect(submitSwapTx(pgpWallet, quote)).resolves.toBe(`0x${'d'.repeat(64)}`);

    expect(sent[0]).toMatchObject({
      chainId: '0xd21cd',
      type: '0x0',
      gas: '0x791a2',
      gasPrice: '0x5d21dba00',
    });
    expect(sent[0]).not.toHaveProperty('gasList');
    expect(sent[0]).not.toHaveProperty('selectedGas');
    expect(sent[0]).not.toHaveProperty('maxFeePerGas');
    expect(sent[0]).not.toHaveProperty('maxPriorityFeePerGas');
  });

  it('fills missing PGP approval gas fields before asking the wallet to sign', async () => {
    const calls: Array<{ method: string; params?: unknown[] | Record<string, unknown> }> = [];
    const provider: Eip1193Provider = {
      request: async <T = unknown>(args: { method: string; params?: unknown[] | Record<string, unknown> }) => {
        calls.push(args);
        if (args.method === 'eth_chainId') return '0xd21cd' as T;
        if (args.method === 'eth_estimateGas') throw new Error('Gas estimation must use the built-in RPC');
        if (args.method === 'eth_sendTransaction') return `0x${'f'.repeat(64)}` as T;
        throw new Error(`Unexpected wallet method ${args.method}`);
      },
    };
    const pgpWallet: WalletState = {
      provider,
      walletId: 'tokenpocket',
      account: '0x1111111111111111111111111111111111111111',
      chainId: 860621,
    };
    const quote: FinalQuote = {
      finalQuoteId: 'pgp-legacy-approval',
      needApprove: true,
      approveTx: {
        to: '0x2222222222222222222222222222222222222222',
        data: '0x095ea7b3',
        maxFeePerGas: '30000000000',
        maxPriorityFeePerGas: '1000000000',
      },
      swapTx: {
        to: '0x3333333333333333333333333333333333333333',
        data: '0x1234',
      },
    };
    publicReadClientMock.request.mockResolvedValueOnce('0x5d21dba00');
    publicReadClientMock.estimateGas.mockResolvedValueOnce(0x64eb1n);
    await expect(submitApproveTx(pgpWallet, quote, async () => undefined)).resolves.toBe(`0x${'f'.repeat(64)}`);

    expect(publicReadClientMock.request).toHaveBeenCalledWith({ method: 'eth_gasPrice' });
    expect(publicReadClientMock.estimateGas).toHaveBeenCalledWith(expect.objectContaining({
      account: pgpWallet.account,
      to: quote.approveTx?.to,
      data: quote.approveTx?.data,
      gasPrice: 25_000_000_000n,
    }));
    expect(calls.some((item) => item.method === 'eth_estimateGas')).toBe(false);
    const sendRequest = calls.find((item) => item.method === 'eth_sendTransaction');
    expect(sendRequest?.params).toEqual([
      expect.objectContaining({
        from: pgpWallet.account,
        to: quote.approveTx?.to,
        data: quote.approveTx?.data,
        gas: '0x791a2',
        gasPrice: '0x5d21dba00',
        chainId: '0xd21cd',
        type: '0x0',
        selectedGas: expect.objectContaining({
          level: 'normal',
          gasPrice: '0x5d21dba00',
        }),
      }),
    ]);
    const sentTransaction = Array.isArray(sendRequest?.params) ? sendRequest.params[0] : undefined;
    expect(sentTransaction).not.toHaveProperty('maxFeePerGas');
    expect(sentTransaction).not.toHaveProperty('maxPriorityFeePerGas');
    expect(calls.some((item) => item.method === 'wallet_sendTransaction')).toBe(false);
  });

  it('can submit approve and swap through an EIP-5792 batch', async () => {
    const provider: Eip1193Provider = {
      request: async <T = unknown>({ method }: { method: string }) => {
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
    const wallet: WalletState = {
      provider,
      walletId: 'metamask',
      account: '0x1111111111111111111111111111111111111111',
      chainId: 56,
    };
    const quote: FinalQuote = {
      finalQuoteId: 'fq',
      needApprove: true,
      approveTx: {
        to: '0x2222222222222222222222222222222222222222',
        data: '0x1234',
      },
      swapTx: {
        to: '0x3333333333333333333333333333333333333333',
        data: '0x5678',
      },
    };

    await expect(submitBatchedFinalQuote(wallet, quote, { gasOverrides: { gasPrice: '6000000000' } })).resolves.toEqual({
      batchId: 'batch_1',
      swapHash: `0x${'b'.repeat(64)}`,
    });
  });
});
