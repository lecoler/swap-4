import { act, renderHook } from '@testing-library/preact';
import { afterEach, expect, it, vi } from 'vitest';
import { useSolanaQuote } from '../../src/ecosystems/solana/pages/use-solana-quote';
import { getSolanaCommonTokens } from '../../src/ecosystems/solana/domains/token-list';
import type { SolanaTrade } from '../../src/ecosystems/solana/domains/types';

const quoteMock = vi.hoisted(() => vi.fn());
vi.mock('../../src/ecosystems/solana/domains/quote', () => ({ fetchSolanaQuote: quoteMock }));
vi.mock('../../src/ecosystems/solana/pages/solana-refresh-task', () => ({ registerSolanaRefreshTask: () => () => undefined }));
afterEach(() => { vi.useRealTimers(); quoteMock.mockReset(); });

it('ignores a slow quote for the previous amount after a newer quote succeeds', async () => {
  vi.useFakeTimers();
  const [payToken, , receiveToken] = getSolanaCommonTokens();
  let finishOld!: (trade: SolanaTrade) => void;
  quoteMock.mockImplementationOnce(() => new Promise<SolanaTrade>((resolve) => { finishOld = resolve; }));
  quoteMock.mockResolvedValueOnce({ outputAmount: '2000000' });
  const setReceiveAmount = vi.fn();
  const input = { payToken, receiveToken, rawPayAmount: 1n, slippageBps: 500, autoSlippage: false, setReceiveAmount };
  const { result, rerender } = renderHook(useSolanaQuote, { initialProps: input });
  await act(async () => { await vi.advanceTimersByTimeAsync(350); await vi.dynamicImportSettled(); });
  expect(quoteMock).toHaveBeenCalledTimes(1);
  rerender({ ...input, rawPayAmount: 2n });
  await act(async () => { await vi.advanceTimersByTimeAsync(350); });
  expect(result.current.quote?.outputAmount).toBe('2000000');
  await act(async () => { finishOld({ outputAmount: '1000000' } as SolanaTrade); });
  expect(result.current.quote?.outputAmount).toBe('2000000');
  expect(result.current.quoteLoading).toBe(false);
});

it('does not request quotes for an empty amount and cancels pending debounce on unmount', async () => {
  vi.useFakeTimers();
  const [payToken, , receiveToken] = getSolanaCommonTokens();
  const input = { payToken, receiveToken, rawPayAmount: 0n, slippageBps: 500, autoSlippage: false, setReceiveAmount: vi.fn() };
  const { rerender, unmount } = renderHook(useSolanaQuote, { initialProps: input });
  await act(async () => { await vi.advanceTimersByTimeAsync(500); });
  expect(quoteMock).not.toHaveBeenCalled();
  rerender({ ...input, rawPayAmount: 1n });
  unmount();
  await act(async () => { await vi.advanceTimersByTimeAsync(500); });
  expect(quoteMock).not.toHaveBeenCalled();
});

it('restarts the bounded optional-content priority window for a newly edited amount', async () => {
  vi.useFakeTimers();
  const [payToken, , receiveToken] = getSolanaCommonTokens();
  quoteMock.mockReturnValue(new Promise(() => undefined));
  const input = { payToken, receiveToken, rawPayAmount: 1n, slippageBps: 500, autoSlippage: false, setReceiveAmount: vi.fn() };
  const { result, rerender } = renderHook(useSolanaQuote, { initialProps: input });
  await act(async () => { await vi.advanceTimersByTimeAsync(350); await vi.dynamicImportSettled(); });
  expect(result.current.quoteCriticalWindowActive).toBe(true);
  await act(async () => { await vi.advanceTimersByTimeAsync(12_000); });
  expect(result.current.quoteCriticalWindowActive).toBe(false);
  expect(result.current.quoteLoading).toBe(true);
  rerender({ ...input, rawPayAmount: 2n });
  expect(result.current.quoteCriticalWindowActive).toBe(true);
  await act(async () => { await vi.advanceTimersByTimeAsync(350); });
  expect(quoteMock).toHaveBeenLastCalledWith(expect.objectContaining({ rawAmount: '2' }));
  expect(result.current.quoteCriticalWindowActive).toBe(true);
});
