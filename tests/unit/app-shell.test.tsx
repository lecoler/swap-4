import { fireEvent, render, screen, waitFor, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from '../../src/app/layout/AppShell';
import { startAppRpcSelection } from '../../src/ecosystems/evm/runtime/rpc-selection-runtime';
import { storeWalletId } from '../../src/ecosystems/evm/domains/wallet/wallet-persistence';
import type { Eip1193Provider } from '../../src/ecosystems/evm/domains/wallet/wallet-types';

vi.mock('../../src/ecosystems/evm/pages/swap/SwapPage', () => ({
  SwapPage: () => <section aria-label="swap-page" />,
}));

vi.mock('../../src/ecosystems/evm/runtime/rpc-selection-runtime', () => ({
  startAppRpcSelection: vi.fn(async () => undefined),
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
    vi.useRealTimers();
    localStorage.clear();
    window.history.replaceState(null, '', '/swap');
    vi.mocked(startAppRpcSelection).mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    Object.defineProperty(window, 'ethereum', {
      configurable: true,
      value: undefined,
    });
    Object.defineProperty(window, 'solana', {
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

    await waitFor(() => expect(screen.getByRole('heading', { name: /Unsupported EVM network|暂不支持该 EVM 网络/ })).toBeTruthy());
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

    await waitFor(() => expect(screen.getByRole('heading', { name: /Unsupported EVM network|暂不支持该 EVM 网络/ })).toBeTruthy());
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

  it('asks for a DApp browser when no wallet or injected network is readable', async () => {
    render(<AppShell />);

    expect(await screen.findByRole('heading', { name: /Please open with a DApp browser|请用 DApp 浏览器访问/ })).toBeTruthy();
    expect(startAppRpcSelection).not.toHaveBeenCalled();
  });

  it('asks for a DApp browser when an EVM provider has no readable chain and no stored wallet', async () => {
    const request = vi.fn(async () => null) as Eip1193Provider['request'];
    installEthereumProvider(request);

    render(<AppShell />);

    expect(await screen.findByRole('heading', { name: /Please open with a DApp browser|请用 DApp 浏览器访问/ })).toBeTruthy();
    expect(request).toHaveBeenCalledWith({ method: 'eth_chainId' });
    expect(startAppRpcSelection).not.toHaveBeenCalled();
  });

  it('shows an unsupported EVM network before loading the EVM runtime', async () => {
    const request = vi.fn(async ({ method }) => {
      if (method === 'eth_chainId') return '0x1';
      return null;
    }) as Eip1193Provider['request'];
    installEthereumProvider(request, {
      chainId: '0x1',
    });

    render(<AppShell />);

    expect(await screen.findByRole('heading', { name: /Unsupported EVM network|暂不支持该 EVM 网络/ })).toBeTruthy();
    expect(startAppRpcSelection).not.toHaveBeenCalled();
  });

  it('shows the unified network list over the blurred swap preview when EVM and Solana are both detected', async () => {
    const request = vi.fn(async ({ method }) => {
      if (method === 'eth_chainId') return '0x38';
      return null;
    }) as Eip1193Provider['request'];
    installEthereumProvider(request, {
      chainId: '0x38',
    });
    Object.defineProperty(window, 'solana', {
      configurable: true,
      value: { isPhantom: true },
    });

    render(<AppShell />);

    const dialog = await screen.findByRole('dialog', { name: /Choose network type|选择网络类型/ });
    expect(document.querySelector('.swap-probe-blur')).toBeTruthy();
    const bscButton = within(dialog).getByRole('button', { name: /BSC/ });
    const solanaButton = within(dialog).getByRole('button', { name: /Solana/ });
    expect(bscButton.querySelector('img')?.getAttribute('src')).toBe('/assets/chains/bnb.png');
    expect(solanaButton.querySelector('img')?.getAttribute('src')).toBe('/assets/chains/sol.png');

    fireEvent.click(bscButton);

    expect(await screen.findByLabelText('swap-page')).toBeTruthy();
    await waitFor(() => expect(localStorage.getItem('w.selectedChain.v1')).toBe('56'));
  });

  it('keeps Solana as a selectable network option in the same overlay list', async () => {
    const request = vi.fn(async ({ method }) => {
      if (method === 'eth_chainId') return '0x38';
      return null;
    }) as Eip1193Provider['request'];
    installEthereumProvider(request, {
      chainId: '0x38',
    });
    Object.defineProperty(window, 'solana', {
      configurable: true,
      value: { isPhantom: true },
    });

    render(<AppShell />);

    const dialog = await screen.findByRole('dialog', { name: /Choose network type|选择网络类型/ });
    fireEvent.click(within(dialog).getByRole('button', { name: /Solana/ }));

    expect(await screen.findByRole('heading', { name: /Solana is not supported yet|暂不支持 Solana/ })).toBeTruthy();
    expect(startAppRpcSelection).not.toHaveBeenCalled();
  });

  it('shows the Solana unsupported state without loading the EVM runtime', async () => {
    Object.defineProperty(window, 'solana', {
      configurable: true,
      value: { isPhantom: true },
    });

    render(<AppShell />);

    expect(await screen.findByRole('heading', { name: /Solana is not supported yet|暂不支持 Solana/ })).toBeTruthy();
    expect(startAppRpcSelection).not.toHaveBeenCalled();
  });

  it('renders EVM without starting rpc selection before the cold first screen is visible', async () => {
    const request = vi.fn(async ({ method }) => {
      if (method === 'eth_chainId') return '0x38';
      return null;
    }) as Eip1193Provider['request'];
    installEthereumProvider(request, {
      chainId: '0x38',
    });

    render(<AppShell />);

    expect(await screen.findByLabelText('swap-page')).toBeTruthy();
    expect(startAppRpcSelection).not.toHaveBeenCalled();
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

    await waitFor(() => expect(startAppRpcSelection).toHaveBeenCalledWith({ chainId: 56 }));
    await waitFor(() => expect(screen.getByRole('button', { name: '0x1111...1111' })).toBeTruthy());
  });
});
