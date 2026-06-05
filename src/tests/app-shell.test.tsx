import { fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from '../layout/AppShell';
import { storeWalletId } from '../wallet/wallet-persistence';
import type { Eip1193Provider } from '../wallet/wallet-types';

vi.mock('../pages/swap/SwapPage', () => ({
  SwapPage: () => <section aria-label="swap-page" />,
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
  });

  afterEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(window, 'ethereum', {
      configurable: true,
      value: undefined,
    });
  });

  it('requests wallet chain switch when a connected user selects another network', async () => {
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
    fireEvent.click(await screen.findByRole('button', { name: /Base/ }));

    await waitFor(() =>
      expect(request).toHaveBeenCalledWith({
        method: 'wallet_switchEthereumChain',
        params: [{ chainId: '0x2105' }],
      }),
    );
    expect(localStorage.getItem('momoswap.selectedChain.v1')).toBe('8453');
  });

  it('uses the restored wallet chain on first launch when no chain was stored', async () => {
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

    await waitFor(() => expect(localStorage.getItem('momoswap.selectedChain.v1')).toBe('8453'));
    expect(screen.getByText('Base')).toBeTruthy();
    expect(request).not.toHaveBeenCalledWith({ method: 'eth_accounts' });
  });

  it('prefers the restored wallet chain over the stored app chain', async () => {
    localStorage.setItem('momoswap.selectedChain.v1', '56');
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

    await waitFor(() => expect(localStorage.getItem('momoswap.selectedChain.v1')).toBe('1'));
    expect(screen.getByText('Ethereum')).toBeTruthy();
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

    await waitFor(() => expect(localStorage.getItem('momoswap:last-wallet-id')).toBeNull());
    expect(request).toHaveBeenCalledWith({ method: 'wallet_getPermissions' });
    expect(request).not.toHaveBeenCalledWith({ method: 'eth_accounts' });
  });
});
