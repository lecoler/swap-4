import { render, waitFor } from '@testing-library/preact';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useSwapAllowanceLifecycle } from '../../src/ecosystems/evm/features/swap/page/use-swap-allowance-lifecycle';
import type { SwapAllowanceContext } from '../../src/ecosystems/evm/domains/wallet/swap-allowance-snapshot';

const allowanceRuntime = vi.hoisted(() => ({
  buildKey: vi.fn(() => 'allowance-key'),
  getSnapshot: vi.fn(),
  subscribe: vi.fn(() => () => undefined),
  markStale: vi.fn(),
  refresh: vi.fn(async () => undefined),
}));

vi.mock('../../src/ecosystems/evm/domains/wallet/swap-allowance-snapshot', () => ({
  buildSwapAllowanceContextKey: allowanceRuntime.buildKey,
  getSwapAllowanceSnapshot: allowanceRuntime.getSnapshot,
  subscribeSwapAllowanceSnapshots: allowanceRuntime.subscribe,
  markSwapAllowanceSnapshotStale: allowanceRuntime.markStale,
  refreshSwapAllowanceSnapshot: allowanceRuntime.refresh,
}));

const context: SwapAllowanceContext = {
  chainId: 56,
  account: '0x1111111111111111111111111111111111111111',
  token: '0x2222222222222222222222222222222222222222',
  spender: '0x3333333333333333333333333333333333333333',
};

function LifecycleProbe(props: {
  gasSavingEnabled: boolean;
  onExplicitInvalidation: () => void;
}) {
  useSwapAllowanceLifecycle({
    context,
    enabled: true,
    gasSavingEnabled: props.gasSavingEnabled,
    onSnapshot: () => undefined,
    onExplicitInvalidation: props.onExplicitInvalidation,
  });
  return null;
}

function setVisibility(value: DocumentVisibilityState) {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    value,
  });
}

describe('useSwapAllowanceLifecycle', () => {
  beforeEach(() => {
    allowanceRuntime.buildKey.mockClear();
    allowanceRuntime.getSnapshot.mockReset().mockReturnValue({
      ...context,
      status: 'ready',
      allowance: 0n,
      revision: 1,
      observedAt: Date.now(),
    });
    allowanceRuntime.subscribe.mockClear();
    allowanceRuntime.markStale.mockClear();
    allowanceRuntime.refresh.mockClear();
    setVisibility('visible');
  });

  it('invalidates and refreshes only after the Gas Saving setting changes', async () => {
    const onExplicitInvalidation = vi.fn();
    const view = render(
      <LifecycleProbe
        gasSavingEnabled={false}
        onExplicitInvalidation={onExplicitInvalidation}
      />,
    );
    await vi.dynamicImportSettled();

    expect(onExplicitInvalidation).not.toHaveBeenCalled();
    view.rerender(
      <LifecycleProbe
        gasSavingEnabled
        onExplicitInvalidation={onExplicitInvalidation}
      />,
    );

    await waitFor(() => expect(allowanceRuntime.refresh).toHaveBeenCalledTimes(1));
    expect(onExplicitInvalidation).toHaveBeenCalledTimes(1);
    expect(allowanceRuntime.markStale).toHaveBeenCalledWith(context);
  });

  it('refreshes once when a backgrounded page becomes visible again', async () => {
    const onExplicitInvalidation = vi.fn();
    render(
      <LifecycleProbe
        gasSavingEnabled={false}
        onExplicitInvalidation={onExplicitInvalidation}
      />,
    );
    await vi.dynamicImportSettled();

    setVisibility('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    setVisibility('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('focus'));

    await waitFor(() => expect(allowanceRuntime.refresh).toHaveBeenCalledTimes(1));
    expect(onExplicitInvalidation).toHaveBeenCalledTimes(1);
    expect(allowanceRuntime.markStale).toHaveBeenCalledWith(context);
  });

  it('does not invalidate allowance when a visible wallet popup only blurs and refocuses the page', async () => {
    const onExplicitInvalidation = vi.fn();
    render(
      <LifecycleProbe
        gasSavingEnabled={false}
        onExplicitInvalidation={onExplicitInvalidation}
      />,
    );
    await vi.dynamicImportSettled();

    window.dispatchEvent(new Event('blur'));
    window.dispatchEvent(new Event('focus'));
    await Promise.resolve();

    expect(document.visibilityState).toBe('visible');
    expect(onExplicitInvalidation).not.toHaveBeenCalled();
    expect(allowanceRuntime.markStale).not.toHaveBeenCalled();
    expect(allowanceRuntime.refresh).not.toHaveBeenCalled();
  });
});
