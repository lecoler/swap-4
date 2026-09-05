import { act, renderHook } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import { useSwapDialog } from '../../src/shared/hooks/use-swap-dialog';

describe('shared swap dialog lifecycle', () => {
  it('switches settings to approvals atomically and releases blocking on unmount', () => {
    const onBlocking = vi.fn();
    const { result, unmount } = renderHook(() => useSwapDialog(onBlocking));
    act(() => result.current.open({ kind: 'settings' }));
    expect(result.current.active).toEqual({ kind: 'settings' });
    expect(onBlocking).toHaveBeenLastCalledWith(true);
    onBlocking.mockClear();
    act(() => result.current.open({ kind: 'approvals' }));
    expect(result.current.active).toEqual({ kind: 'approvals' });
    expect(onBlocking).not.toHaveBeenCalled();
    unmount();
    expect(onBlocking).toHaveBeenLastCalledWith(false);
  });

  it('preserves selector return context without opening two dialogs', () => {
    const { result } = renderHook(() => useSwapDialog());
    act(() => result.current.open({ kind: 'select', side: 'receive' }));
    expect(result.current.active).toEqual({ kind: 'select', side: 'receive' });
    act(() => result.current.open({ kind: 'manage', returnSide: 'receive' }));
    expect(result.current.active).toEqual({ kind: 'manage', returnSide: 'receive' });
    act(() => result.current.open({ kind: 'risk', side: 'pay' }));
    expect(result.current.active).toEqual({ kind: 'risk', side: 'pay' });
    act(() => result.current.close());
    expect(result.current.active).toBeNull();
  });
});
