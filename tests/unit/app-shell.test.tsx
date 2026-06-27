import { fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from '../../src/app/layout/AppShell';
import { preloadDefaultGasPriceWei } from '../../src/domains/wallet/gas-price-cache';
import { startRpcSelection } from '../../src/domains/rpc/rpc-selector';
import { storeWalletId } from '../../src/domains/wallet/wallet-persistence';
import type { Eip1193Provider } from '../../src/domains/wallet/wallet-types';

vi.mock('../../src/pages/swap/SwapPage', () => ({
  SwapPage: () => <section aria-label="swap-page" />,
}));

vi.mock('../../src/domains/wallet/gas-price-cache', () => ({
  preloadDefaultGasPriceWei: vi.fn(async () => 1n),
}));

vi.mock('../../src/domains/rpc/rpc-selector', () => ({
  startRpcSelection: vi.fn(async () => undefined),
}));

function installEthereumProvider(request: Eip1193Provider['request'], exposed: Partial<Eip1193Provider> = {}) {
  Object.defineProperty(window, 'ethereum', {
    configurable: true,
    value: {
      isMetaMask: true,
      on: vi.fn(),
      removeListener: vi.fn(),
      request,
      ...exposed,
    },
  });
}

describe('AppShell network selection', () => {
  beforeEach(() => {
    localStorage.clear();
    window.history.replaceState(null, '', '/swap');
    vi.mocked(preloadDefaultGasPriceWei).mockClear();
    vi.mocked(startRpcSelection).mockClear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(window, 'ethereum', {
      configurable: true,
      value: undefined,
    });
  });

  it('temporarily exposes only BSC in the network selector', async () => {
    storeWalletId('metamask');
    const request = vi.fn(async ({ method }) => {
      if (method === 'eth_chainId') return '0x38';
      if (method === 'wallet_switchEthereumChain') return null;
      return null;
    }) as Eip1193Provider['request'];
    installEthereumProvider(request, {
      selectedAddress: '0x1111111111111111111111111111111111111111',
      chainId: '0x38',
    });

    render(<AppShell />);

    await waitFor(() => expect(screen.getByRole('button', { name: '0x1111...1111' })).toBeTruthy());
    expect(request).not.toHaveBeenCalledWith({ method: 'eth_accounts' });
    fireEvent.click(screen.getByRole('button', { name: '选择网络' }));

    expect(await screen.findByRole('button', { name: /BSC/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /BASE/ })).toBeNull();
  });

  it('does not restore a disabled wallet chain on first launch', async () => {
    storeWalletId('metamask');
    const request = vi.fn(async ({ method }) => {
      if (method === 'eth_chainId') return '0x2105';
      return null;
    }) as Eip1193Provider['request'];
    installEthereumProvider(request, {
      selectedAddress: '0x1111111111111111111111111111111111111111',
      chainId: '0x2105',
    });

    render(<AppShell />);

    await waitFor(() => expect(screen.getByRole('button', { name: '网络不一致' })).toBeTruthy());
    expect(localStorage.getItem('w.selectedChain.v1')).toBeNull();
    expect(screen.queryByText('BASE')).toBeNull();
    expect(request).not.toHaveBeenCalledWith({ method: 'eth_accounts' });
  });

  it('keeps stored BSC when the restored wallet chain is disabled', async () => {
    localStorage.setItem('w.selectedChain.v1', '56');
    storeWalletId('metamask');
    const request = vi.fn(async ({ method }) => {
      if (method === 'eth_chainId') return '0x1';
      return null;
    }) as Eip1193Provider['request'];
    installEthereumProvider(request, {
      selectedAddress: '0x1111111111111111111111111111111111111111',
      chainId: '0x1',
    });

    render(<AppShell />);

    await waitFor(() => expect(screen.getByRole('button', { name: '网络不一致' })).toBeTruthy());
    expect(localStorage.getItem('w.selectedChain.v1')).toBe('56');
    expect(screen.queryByText('ETH')).toBeNull();
  });

  it('restores an authorized wallet through permissions when no exposed account exists', async () => {
    storeWalletId('metamask');
    const request = vi.fn(async ({ method }) => {
      if (method === 'wallet_getPermissions') return [{ parentCapability: 'eth_accounts' }];
      if (method === 'eth_accounts') return ['0x1111111111111111111111111111111111111111'];
      if (method === 'eth_chainId') return '0x38';
      return null;
    }) as Eip1193Provider['request'];
    installEthereumProvider(request);

    render(<AppShell />);

    await waitFor(() => expect(screen.getByRole('button', { name: '0x1111...1111' })).toBeTruthy());
    expect(request).toHaveBeenCalledWith({ method: 'wallet_getPermissions' });
    expect(request).toHaveBeenCalledWith({ method: 'eth_accounts' });
  });

  it('does not read accounts on first launch when permission is missing', async () => {
    storeWalletId('metamask');
    const request = vi.fn(async ({ method }) => {
      if (method === 'wallet_getPermissions') return [];
      return null;
    }) as Eip1193Provider['request'];
    installEthereumProvider(request);

    render(<AppShell />);

    await waitFor(() => expect(localStorage.getItem('w:last-wallet-id')).toBeNull());
    expect(request).toHaveBeenCalledWith({ method: 'wallet_getPermissions' });
    expect(request).not.toHaveBeenCalledWith({ method: 'eth_accounts' });
  });

  it('defers first screen gas preload through delayed idle', async () => {
    vi.useFakeTimers();
    const restoreIdle = window.requestIdleCallback;
    const restoreCancel = window.cancelIdleCallback;
    Object.defineProperty(window, 'requestIdleCallback', {
      configurable: true,
      value: (cb: IdleRequestCallback) => {
        window.setTimeout(() => cb({ didTimeout: false, timeRemaining: () => 50 }), 0);
        return 1;
      },
    });
    Object.defineProperty(window, 'cancelIdleCallback', { configurable: true, value: vi.fn() });

    render(<AppShell />);

    await vi.advanceTimersByTimeAsync(0);
    expect(preloadDefaultGasPriceWei).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(799);
    expect(preloadDefaultGasPriceWei).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(preloadDefaultGasPriceWei).toHaveBeenCalledWith(56);

    Object.defineProperty(window, 'requestIdleCallback', { configurable: true, value: restoreIdle });
    Object.defineProperty(window, 'cancelIdleCallback', { configurable: true, value: restoreCancel });
    vi.useRealTimers();
  });

  it('defers rpc selection on cold launch without a stored wallet', async () => {
    vi.useFakeTimers();
    const restoreIdle = window.requestIdleCallback;
    const restoreCancel = window.cancelIdleCallback;
    Object.defineProperty(window, 'requestIdleCallback', {
      configurable: true,
      value: (cb: IdleRequestCallback) => {
        window.setTimeout(() => cb({ didTimeout: false, timeRemaining: () => 50 }), 0);
        return 1;
      },
    });
    Object.defineProperty(window, 'cancelIdleCallback', { configurable: true, value: vi.fn() });

    render(<AppShell />);

    await vi.advanceTimersByTimeAsync(0);
    expect(startRpcSelection).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(799);
    expect(startRpcSelection).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(startRpcSelection).toHaveBeenCalledWith({ chainId: 56, injectedProvider: undefined });

    Object.defineProperty(window, 'requestIdleCallback', { configurable: true, value: restoreIdle });
    Object.defineProperty(window, 'cancelIdleCallback', { configurable: true, value: restoreCancel });
    vi.useRealTimers();
  });

  it('keeps rpc selection immediate when restoring a stored wallet', async () => {
    storeWalletId('metamask');
    const request = vi.fn(async ({ method }) => {
      if (method === 'eth_chainId') return '0x38';
      return null;
    }) as Eip1193Provider['request'];
    installEthereumProvider(request, {
      selectedAddress: '0x1111111111111111111111111111111111111111',
      chainId: '0x38',
    });

    render(<AppShell />);

    expect(startRpcSelection).toHaveBeenCalledWith({ chainId: 56, injectedProvider: expect.any(Object) });
    await waitFor(() => expect(screen.getByRole('button', { name: '0x1111...1111' })).toBeTruthy());
  });
});
