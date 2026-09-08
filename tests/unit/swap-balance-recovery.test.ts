import { mockQuoteActions } from '../fixtures/swap-quote-actions';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/preact';
import { runSwapReadiness } from '../../src/ecosystems/evm/features/swap/page/swap-readiness-runtime';
import { preloadSwapRefreshRuntime, useSwapRefreshEffect } from '../../src/ecosystems/evm/features/swap/page/use-swap-refresh-effect';
import { globalRefreshScheduler } from '../../src/shared/scheduler/global-refresh-scheduler';
import { buildSwapAsyncContext } from '../../src/ecosystems/evm/features/swap/page/swap-async-context';
import type { SwapRefreshEffectInput } from '../../src/ecosystems/evm/features/swap/page/swap-refresh-types';

const reads = vi.hoisted(() => ({ queued: vi.fn(), multi: vi.fn(), single: vi.fn() }));
vi.mock('../../src/ecosystems/evm/domains/wallet/balances', () => ({
  readTokenBalancesInfoQueuedMulticall: reads.queued,
  readTokenBalancesInfoMulticall: reads.multi,
  readTokenBalance: reads.single,
}));
const account = '0x1111111111111111111111111111111111111111' as const;
const tokenIn = {
  chainId: 56, address: '0x0000000000000000000000000000000000000000' as const,
  symbol: 'BNB', decimals: 18,
};
const tokenOut = { ...tokenIn, address: '0x2222222222222222222222222222222222222222' as const, symbol: 'OUT' };
const recovered = {
  [`56:${tokenIn.address}`]: { formatted: '20', raw: 20n * 10n ** 18n },
  [`56:${tokenOut.address}`]: { formatted: '10', raw: 10n * 10n ** 18n },
};
const control = { isStopped: () => false, quoteControllerRef: { current: undefined } };
function fixture() {
  return {
    chainId: 56,
    currentQuoteKey: '',
    readinessPrecheckKey: '',
    activePriceTokens: [],
    hasActiveAmount: false,
    activeSwapMode: 'unified',
    status: 'idle',
    balanceDirtyKey: '56:account:pair:1',
    balanceDirtyKeyRef: { current: '' },
    wallet: { chainId: 56, account },
    tokenIn,
    tokenOut,
    latestSwapAsyncContextRef: { current: buildSwapAsyncContext({ quoteKey: '', tokenIn, tokenOut, account }) },
    readinessPrecheckKeyRef: { current: '' },
    swapRefreshHandleRef: { current: null },
    pendingSwapRefreshRunKeyRef: { current: '' },
    quoteActions: mockQuoteActions(),
    setPayBalance: vi.fn(),
    setReceiveBalance: vi.fn(),
  } as unknown as SwapRefreshEffectInput;
}
beforeEach(() => {
  for (const read of Object.values(reads)) read.mockReset().mockRejectedValue(new Error('RPC unavailable'));
});
afterEach(() => { cleanup(); globalRefreshScheduler.clearTasks(); vi.useRealTimers(); });

describe('swap balance failure recovery', () => {
  it('recovers in the same read through direct multicall when the queue fails', async () => {
    const input = fixture();
    reads.multi.mockResolvedValue(recovered);
    await runSwapReadiness(input, control);
    expect(input.setPayBalance).toHaveBeenLastCalledWith('20');
    expect(input.setReceiveBalance).toHaveBeenLastCalledWith('10');
    expect(input.balanceDirtyKeyRef.current).toBe(input.balanceDirtyKey);
    expect(reads.multi).toHaveBeenCalledOnce();
    expect(reads.single).not.toHaveBeenCalled();
  });

  it('keeps the previous balances and releases a failed dirty read for recovery', async () => {
    const input = fixture();
    await runSwapReadiness(input, control);
    expect(input.setPayBalance).not.toHaveBeenCalled();
    expect(input.setReceiveBalance).not.toHaveBeenCalled();
    expect(input.balanceDirtyKeyRef.current).toBe('');
    reads.queued.mockResolvedValue(recovered);
    await runSwapReadiness(input, control);
    expect(input.setPayBalance).toHaveBeenLastCalledWith('20');
    expect(input.setReceiveBalance).toHaveBeenLastCalledWith('10');
    expect(input.balanceDirtyKeyRef.current).toBe(input.balanceDirtyKey);
    await runSwapReadiness(input, control);
    expect(reads.queued).toHaveBeenCalledTimes(2);
  });

  it('retains partial batch success without marking the missing balance complete', async () => {
    const input = fixture();
    reads.queued.mockResolvedValue({ [`56:${tokenIn.address}`]: recovered[`56:${tokenIn.address}`] });
    await runSwapReadiness(input, control);
    expect(input.setPayBalance).toHaveBeenLastCalledWith('20');
    expect(input.setReceiveBalance).not.toHaveBeenCalled();
    expect(input.balanceDirtyKeyRef.current).toBe('');
    reads.queued.mockResolvedValue(recovered);
    await runSwapReadiness(input, control);
    expect(input.setReceiveBalance).toHaveBeenLastCalledWith('10');
    expect(input.balanceDirtyKeyRef.current).toBe(input.balanceDirtyKey);
  });

  it('keeps the successful single fallback when the other fallback rejects', async () => {
    const input = fixture();
    reads.single.mockImplementation(async (_owner, token) => {
      if (token.address === tokenIn.address) return '0';
      throw new Error('read failed');
    });
    await runSwapReadiness(input, control);
    expect(input.setPayBalance).toHaveBeenLastCalledWith('0');
    expect(input.setReceiveBalance).not.toHaveBeenCalled();
    expect(input.balanceDirtyKeyRef.current).toBe('');
  });

  it('releases a cancelled read without overwriting the new account or a different dirty key', async () => {
    const input = fixture();
    let resolve!: (value: typeof recovered) => void;
    reads.queued.mockImplementation(() => new Promise((done) => { resolve = done; }));
    let stopped = false;
    const pending = runSwapReadiness(input, { ...control, isStopped: () => stopped });
    await vi.waitFor(() => expect(reads.queued).toHaveBeenCalledOnce());
    await runSwapReadiness(input, control);
    expect(reads.queued).toHaveBeenCalledOnce();
    stopped = true;
    input.balanceDirtyKeyRef.current = 'new-account-key';
    resolve(recovered);
    await pending;
    expect(input.setPayBalance).not.toHaveBeenCalled();
    expect(input.balanceDirtyKeyRef.current).toBe('new-account-key');
  });

  it('recovers through the real scheduler without a page reload, pair change or amount', async () => {
    await preloadSwapRefreshRuntime();
    vi.useFakeTimers();
    const input = fixture();
    reads.queued.mockResolvedValue({});
    renderHook(useSwapRefreshEffect, { initialProps: input });
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(reads.queued).toHaveBeenCalled();
    expect(input.setPayBalance).not.toHaveBeenCalled();
    reads.queued.mockResolvedValue(recovered);
    window.dispatchEvent(new Event('online'));
    document.dispatchEvent(new Event('visibilitychange'));
    await act(async () => { await vi.advanceTimersByTimeAsync(15000); });
    expect(input.setPayBalance).toHaveBeenLastCalledWith('20');
    expect(input.setReceiveBalance).toHaveBeenLastCalledWith('10');
    const calls = reads.queued.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(30000); });
    expect(reads.queued).toHaveBeenCalledTimes(calls);
  });
});
