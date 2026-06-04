import { fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from '../layout/AppShell';
import { storeWalletId } from '../wallet/wallet-persistence';
import type { Eip1193Provider } from '../wallet/wallet-types';

vi.mock('../pages/swap/SwapPage', () => ({
  SwapPage: () => <section aria-label="swap-page" />,
}));

function installEthereumProvider(request: Eip1193Provider['request']) {
  Object.defineProperty(window, 'ethereum', {
    configurable: true,
    value: {
      isMetaMask: true,
      on: vi.fn(),
      removeListener: vi.fn(),
      request,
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
      if (method === 'eth_accounts') return ['0x1111111111111111111111111111111111111111'];
      if (method === 'eth_chainId') return '0x38';
      if (method === 'wallet_switchEthereumChain') return null;
      return null;
    }) as Eip1193Provider['request'];
    installEthereumProvider(request);

    render(<AppShell />);

    await waitFor(() => expect(request).toHaveBeenCalledWith({ method: 'eth_accounts' }));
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
      if (method === 'eth_accounts') return ['0x1111111111111111111111111111111111111111'];
      if (method === 'eth_chainId') return '0x2105';
      return null;
    }) as Eip1193Provider['request'];
    installEthereumProvider(request);

    render(<AppShell />);

    await waitFor(() => expect(localStorage.getItem('momoswap.selectedChain.v1')).toBe('8453'));
    expect(screen.getByText('Base')).toBeTruthy();
  });
});
