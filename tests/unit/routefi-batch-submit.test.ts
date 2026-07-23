import { describe, expect, it, vi } from 'vitest';
import {
  submitRouteFiAtomicBatch,
  waitForRouteFiAtomicBatchStatus,
} from '../../src/ecosystems/evm/domains/routefi/onchain/batch-submit';
import type { FinalQuote } from '../../src/ecosystems/evm/domains/routefi/types';
import type { Eip1193Provider, WalletState } from '../../src/ecosystems/evm/domains/wallet/wallet-types';

const account = '0x1111111111111111111111111111111111111111';
const token = '0x2222222222222222222222222222222222222222';
const executor = '0x3333333333333333333333333333333333333333';

function wallet(request: ReturnType<typeof vi.fn>): WalletState {
  return {
    walletId: 'metamask',
    account,
    chainId: 56,
    provider: { request: request as Eip1193Provider['request'] },
  };
}

function finalQuote(overrides: Partial<FinalQuote> = {}): FinalQuote {
  return {
    finalQuoteId: 'final_1',
    needApprove: true,
    approveTx: {
      to: token,
      data: '0x1234',
      gas: '50000',
      gasPrice: '7000000000',
      maxFeePerGas: '8000000000',
      maxPriorityFeePerGas: '1000000000',
    },
    swapTx: {
      to: executor,
      data: '0x5678',
      value: '16',
      gasLimit: '300000',
      gasPrice: '6000000000',
    },
    ...overrides,
  };
}

describe('RouteFi atomic batch submission', () => {
  it('fresh-checks capability and sends approve then swap with wallet-managed gas', async () => {
    const request = vi.fn(async ({ method }: { method: string }) => {
      if (method === 'wallet_getCapabilities') {
        return { '0x38': { atomic: { status: 'ready' } } };
      }
      if (method === 'wallet_sendCalls') return { id: 'batch_1' };
      throw new Error(`Unexpected method ${method}`);
    });

    await expect(submitRouteFiAtomicBatch(wallet(request), finalQuote())).resolves.toEqual({ batchId: 'batch_1' });

    expect(request.mock.calls.map(([args]) => args.method)).toEqual([
      'wallet_getCapabilities',
      'wallet_sendCalls',
    ]);
    expect(request.mock.calls[1]?.[0]).toEqual({
      method: 'wallet_sendCalls',
      params: [{
        version: '2.0.0',
        from: account,
        chainId: '0x38',
        atomicRequired: true,
        calls: [
          { to: token, data: '0x1234' },
          { to: executor, data: '0x5678', value: '0x10' },
        ],
      }],
    });
  });

  it('keeps reset, target approval, and swap ordered in one atomic batch', async () => {
    const request = vi.fn(async ({ method }: { method: string }) => {
      if (method === 'wallet_sendCalls') return { id: 'batch_reset' };
      throw new Error(`Unexpected method ${method}`);
    });
    const quote = finalQuote({
      approveTxs: [
        { to: token, data: '0x0000' },
        { to: token, data: '0xffff' },
      ],
    });

    await expect(submitRouteFiAtomicBatch(wallet(request), quote, {
      capabilityAlreadyRefreshed: true,
    })).resolves.toEqual({ batchId: 'batch_reset' });

    expect(request).toHaveBeenCalledWith(expect.objectContaining({
      method: 'wallet_sendCalls',
      params: [expect.objectContaining({
        calls: [
          { to: token, data: '0x0000' },
          { to: token, data: '0xffff' },
          { to: executor, data: '0x5678', value: '0x10' },
        ],
      })],
    }));
  });

  it('rejects a final quote without a required approval call', async () => {
    const request = vi.fn();
    await expect(submitRouteFiAtomicBatch(wallet(request), finalQuote({ approveTx: undefined })))
      .rejects.toThrow('ROUTEFI_ATOMIC_APPROVAL_REQUIRED');
    await expect(submitRouteFiAtomicBatch(wallet(request), finalQuote({ needApprove: false })))
      .rejects.toThrow('ROUTEFI_ATOMIC_APPROVAL_REQUIRED');
    expect(request).not.toHaveBeenCalled();
  });

  it('does not fall back to sequential sends after wallet_sendCalls throws', async () => {
    const request = vi.fn(async ({ method }: { method: string }) => {
      if (method === 'wallet_getCapabilities') return { '0x38': { atomic: { status: 'supported' } } };
      if (method === 'wallet_sendCalls') throw new Error('wallet rejected');
      throw new Error(`Unexpected method ${method}`);
    });

    await expect(submitRouteFiAtomicBatch(wallet(request), finalQuote())).rejects.toThrow('wallet rejected');
    expect(request.mock.calls.map(([args]) => args.method)).toEqual([
      'wallet_getCapabilities',
      'wallet_sendCalls',
    ]);
  });

  it('keeps status 100 and transport errors pending', async () => {
    const pending = vi.fn().mockResolvedValue({ status: 100 });
    await expect(waitForRouteFiAtomicBatchStatus(wallet(pending), 'batch_1', { attempts: 1 }))
      .resolves.toEqual({ state: 'pending', batchId: 'batch_1' });

    const transportError = vi.fn().mockRejectedValue(new Error('temporary RPC error'));
    await expect(waitForRouteFiAtomicBatchStatus(wallet(transportError), 'batch_2', { attempts: 1 }))
      .resolves.toEqual({ state: 'pending', batchId: 'batch_2' });
  });

  it('reports success only for status 200 with atomic true and all receipts successful', async () => {
    const firstHash = `0x${'a'.repeat(64)}` as const;
    const lastHash = `0x${'b'.repeat(64)}` as const;
    const request = vi.fn().mockResolvedValue({
      status: 200,
      atomic: true,
      receipts: [
        { transactionHash: firstHash, status: '0x1' },
        { transactionHash: lastHash, status: '0x1' },
      ],
    });

    await expect(waitForRouteFiAtomicBatchStatus(wallet(request), 'batch_1', { attempts: 1 }))
      .resolves.toEqual({ state: 'success', batchId: 'batch_1', txHash: lastHash });
  });

  it.each([
    [{ status: 200, atomic: false, receipts: [{ transactionHash: `0x${'a'.repeat(64)}`, status: '0x1' }] }, 'invalid-atomicity'],
    [{ status: 200, atomic: true, receipts: [{ transactionHash: `0x${'a'.repeat(64)}`, status: '0x0' }] }, 'reverted-receipt'],
    [{ status: 200, atomic: true, receipts: [] }, 'invalid-atomicity'],
  ] as const)('rejects invalid successful status %#', async (response, status) => {
    const request = vi.fn().mockResolvedValue(response);
    await expect(waitForRouteFiAtomicBatchStatus(wallet(request), 'batch_1', { attempts: 1 }))
      .resolves.toMatchObject({ state: 'failed', batchId: 'batch_1', status });
  });

  it.each([400, 500, 600] as const)('reports EIP-5792 terminal failure for status %s', async (status) => {
    const request = vi.fn().mockResolvedValue({ status });
    await expect(waitForRouteFiAtomicBatchStatus(wallet(request), 'batch_1', { attempts: 1 }))
      .resolves.toEqual({ state: 'failed', batchId: 'batch_1', status });
  });

  it('keeps a timed-out batch resumable by batch id', async () => {
    const request = vi.fn().mockResolvedValue({ status: 100 });
    await expect(waitForRouteFiAtomicBatchStatus(wallet(request), 'batch_timeout', { attempts: 2, intervalMs: 0 }))
      .resolves.toEqual({ state: 'pending', batchId: 'batch_timeout' });
    expect(request).toHaveBeenCalledTimes(2);
  });
});
