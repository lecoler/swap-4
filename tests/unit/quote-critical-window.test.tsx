import { act, renderHook } from '@testing-library/preact';
import { afterEach, expect, it, vi } from 'vitest';
import { useQuoteCriticalWindow } from '../../src/ecosystems/evm/features/swap/page/use-quote-critical-window';

afterEach(() => vi.useRealTimers());

it('prioritizes each new quote, releases on result or error, and bounds waiting', () => {
  vi.useFakeTimers();
  const onChange = vi.fn();
  const base = { chainId: 56, editedSide: 'pay' as const, amount: '1',
    currentQuoteKey: 'a', executablePreviewKey: '', status: 'previewLoading' as const, onChange };
  const { result, rerender, unmount } = renderHook(useQuoteCriticalWindow, { initialProps: base });
  expect(result.current).toEqual([true, false]);
  act(() => { vi.advanceTimersByTime(12_000); });
  expect(result.current[0]).toBe(false);
  rerender({ ...base, currentQuoteKey: 'b' });
  expect(result.current[0]).toBe(true);
  rerender({ ...base, currentQuoteKey: 'b', executablePreviewKey: 'b' });
  expect(result.current).toEqual([false, true]);
  rerender({ ...base, amount: '' });
  expect(result.current[0]).toBe(false);
  unmount();
  expect(onChange).toHaveBeenLastCalledWith(false);
  expect(vi.getTimerCount()).toBe(0);
});

it.each(['quoteUnavailable', 'tradingUnavailable', 'rateLimited', 'error'] as const)(
  'does not starve background work after %s', (status) => {
    const { result } = renderHook(() => useQuoteCriticalWindow({ chainId: 56, editedSide: 'pay',
      amount: '1', currentQuoteKey: 'a', executablePreviewKey: '', status }));
    expect(result.current[0]).toBe(false);
  },
);
