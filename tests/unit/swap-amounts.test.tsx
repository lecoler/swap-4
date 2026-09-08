import { act, renderHook } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';
import { useSwapAmounts } from '../../src/ecosystems/evm/features/swap/page/use-swap-amounts';

describe('swap amount ownership', () => {
  it('keeps exact-output intent when a quote writes the passive amount', () => {
    const { result } = renderHook(useSwapAmounts);
    act(() => result.current.edit('receive', '2'));
    act(() => result.current.setPayAmount('0.123456789123456789'));
    expect(result.current.editedSide).toBe('receive');
    expect(result.current.receiveAmount).toBe('2');
    expect(result.current.payAmount).toBe('0.123456789123456789');
    act(() => result.current.clear());
    expect(result.current).toMatchObject({ payAmount: '', receiveAmount: '', editedSide: 'pay' });
  });

  it('reverses the event snapshot even when invalidation has queued a clear', () => {
    const { result } = renderHook(useSwapAmounts);
    act(() => {
      result.current.edit('pay', '1');
      result.current.setReceiveAmount('0.308641972808641972');
    });
    const snapshot = result.current;
    act(() => {
      result.current.setReceiveAmount('');
      result.current.reverse(snapshot, 18, 18);
    });
    expect(result.current).toMatchObject({ payAmount: '0.308641972', receiveAmount: '1', editedSide: 'pay' });
  });

  it('retains field validation until the field reports that it is valid', () => {
    const { result, rerender } = renderHook(useSwapAmounts);
    act(() => result.current.setPayInputIssue(true));
    const write = result.current.setPayAmount;
    rerender();
    expect(result.current.invalidInput).toBe(true);
    expect(result.current.setPayAmount).toBe(write);
    act(() => result.current.setPayInputIssue(false));
    expect(result.current.invalidInput).toBe(false);
  });
});
