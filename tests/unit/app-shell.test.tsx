import { fireEvent, render, screen, waitFor, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from '../../src/app/layout/AppShell';
import { startAppRpcSelection } from '../../src/ecosystems/evm/runtime/rpc-selection-runtime';
import { storeWalletId } from '../../src/ecosystems/evm/domains/wallet/wallet-persistence';
import type { Eip1193Provider } from '../../src/ecosystems/evm/domains/wallet/wallet-types';

vi.mock('../../src/ecosystems/evm/pages/swap/SwapPage', () => ({
  SwapPage: () => <section aria-label="swap-page" />,
}));

vi.mock('../../src/shared/pages/TransactionRecordsPage', () => ({
  TransactionRecordsPage: (props: { chainId: number; walletAddress?: string; onConnectWallet: () => void }) => (
    <section
      role="region"
      aria-label="records-props"
      data-chain-id={props.chainId}
      data-wallet-address={props.walletAddress ?? ''}
    >
      <button type="button" onClick={props.onConnectWallet}>open-record-wallet</button>
    </section>
  ),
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

  it('exposes BSC and Solana in the EVM network selector', async () => {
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

    await waitFor(
      () => expect(screen.getByRole('button', { name: '0x1111...1111' })).toBeTruthy(),
      { timeout: 5000 },
    );
    expect(request).not.toHaveBeenCalledWith({ method: 'eth_accounts' });
    fireEvent.click(screen.getByRole('button', { name: '选择网络' }));

    expect(await screen.findByRole('button', { name: /BSC/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Solana/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /BASE/ })).toBeNull();
  }, 10_000);

  it('passes the connected EVM wallet context to transaction records', async () => {
    window.history.replaceState(null, '', '/transactions');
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

    const page = await screen.findByRole('region', { name: 'records-props' }, { timeout: 5000 });
    await waitFor(
      () => {
        expect(page.getAttribute('data-chain-id')).toBe('56');
        expect(page.getAttribute('data-wallet-address')).toBe('0x1111111111111111111111111111111111111111');
      },
      { timeout: 5000 },
    );

    fireEvent.click(within(page).getByRole('button', { name: 'open-record-wallet' }));
    expect(await screen.findByRole('dialog', { name: /Wallet details|钱包详情/ })).toBeTruthy();
  });

  it('can switch from the EVM network selector to the Solana swap route', async () => {
    const request = vi.fn(async ({ method }) => {
      if (method === 'eth_chainId') return '0x38';
      return null;
    }) as Eip1193Provider['request'];
    installEthereumProvider(request, {
      chainId: '0x38',
    });

    render(<AppShell />);

    expect(await screen.findByLabelText('swap-page')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '选择网络' }));
    const dialog = await screen.findByRole('dialog', { name: /Select network|选择网络/ });
    fireEvent.click(within(dialog).getByRole('button', { name: /Solana/ }));

    expect(await screen.findByRole('button', { name: '连接钱包' }, { timeout: 5000 })).toBeTruthy();
    expect(screen.getByRole('button', { name: '选择网络' }).textContent).toContain('Solana');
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

    expect(await screen.findByRole('heading', { name: /Unsupported EVM network|暂不支持该 EVM 网络/ })).toBeTruthy();
    expect(screen.getByRole('banner')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'MuskSwap' })).toBeTruthy();
    expect(screen.getByLabelText(/Language|语言/)).toBeTruthy();
    expect(localStorage.getItem('w.selectedChain.v1')).toBeNull();
    expect(screen.queryByText('BASE')).toBeNull();
    expect(screen.getByRole('button', { name: /Enter BSC|进入 BSC/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Choose another network|选择其他网络/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Retry wallet detection|重新检测钱包/ })).toBeTruthy();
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

    expect(await screen.findByRole('heading', { name: /Unsupported EVM network|暂不支持该 EVM 网络/ })).toBeTruthy();
    expect(localStorage.getItem('w.selectedChain.v1')).toBe('56');
    expect(screen.queryByText('ETH')).toBeNull();
  });

  it('recovers stale EVM wallet storage by entering BSC without requesting a connection or wallet switch', async () => {
    localStorage.setItem('w.selectedNetworkKind.v1', 'evm');
    localStorage.setItem('w.selectedChain.v1', '56');
    storeWalletId('metamask');
    const request = vi.fn(async ({ method }) => {
      if (method === 'eth_chainId') return '0x1';
      if (method === 'wallet_getPermissions') return [];
      return null;
    }) as Eip1193Provider['request'];
    installEthereumProvider(request);
    Object.defineProperty(window, 'solana', {
      configurable: true,
      value: { isPhantom: true },
    });

    render(<AppShell />);

    expect(await screen.findByRole('heading', { name: /Unsupported EVM network|暂不支持该 EVM 网络/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Enter BSC|进入 BSC/ }));

    expect(await screen.findByLabelText('swap-page')).toBeTruthy();
    await waitFor(() => expect(localStorage.getItem('w:last-wallet-id')).toBeNull());
    expect(localStorage.getItem('w.selectedNetworkKind.v1')).toBe('evm');
    expect(localStorage.getItem('w.selectedChain.v1')).toBe('56');
    expect(request).toHaveBeenCalledWith({ method: 'wallet_getPermissions' });
    expect(request).not.toHaveBeenCalledWith({ method: 'eth_requestAccounts' });
    expect(request).not.toHaveBeenCalledWith({ method: 'wallet_switchEthereumChain' });
  });

  it('opens the shared network selector from the unsupported state and can enter Solana', async () => {
    localStorage.setItem('w.selectedNetworkKind.v1', 'evm');
    const request = vi.fn(async ({ method }) => {
      if (method === 'eth_chainId') return '0x1';
      return null;
    }) as Eip1193Provider['request'];
    installEthereumProvider(request);

    render(<AppShell />);

    expect(await screen.findByRole('heading', { name: /Unsupported EVM network|暂不支持该 EVM 网络/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Choose another network|选择其他网络/ }));
    const dialog = await screen.findByRole('dialog', { name: /Select network|选择网络/ });
    expect(within(dialog).getByRole('button', { name: /BSC/ })).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: /Solana/ }));

    expect(await screen.findByRole('button', { name: '连接钱包' }, { timeout: 5000 })).toBeTruthy();
    expect(localStorage.getItem('w.selectedNetworkKind.v1')).toBe('solana');
  });

  it('re-probes the wallet network and recovers after the injected chain changes to BSC', async () => {
    let chainId = '0x1';
    const request = vi.fn(async ({ method }: { method: string }) => {
      if (method === 'eth_chainId') return chainId;
      return null;
    });
    installEthereumProvider(request as Eip1193Provider['request']);

    render(<AppShell />);

    expect(await screen.findByRole('heading', { name: /Unsupported EVM network|暂不支持该 EVM 网络/ })).toBeTruthy();
    chainId = '0x38';
    fireEvent.click(screen.getByRole('button', { name: /Retry wallet detection|重新检测钱包/ }));

    expect(await screen.findByLabelText('swap-page')).toBeTruthy();
    expect(request.mock.calls.filter(([requestArgs]) => requestArgs.method === 'eth_chainId')).toHaveLength(2);
    expect(request).not.toHaveBeenCalledWith({ method: 'eth_requestAccounts' });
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
    expect(screen.getByRole('banner')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'MuskSwap' })).toBeTruthy();
    expect(screen.getByLabelText(/Language|语言/)).toBeTruthy();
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

  it('shows wallet detection status in the network selector instead of the gaussian probe loading card', () => {
    const request = vi.fn(() => new Promise(() => undefined)) as Eip1193Provider['request'];
    installEthereumProvider(request);

    render(<AppShell />);

    const dialog = screen.getByRole('dialog', { name: /Select network|选择网络/ });
    expect(dialog).toBeTruthy();
    expect(screen.getByText(/Detecting wallet environment|正在检测钱包环境/)).toBeTruthy();
    expect(within(dialog).queryByRole('button', { name: /Close|关闭/ })).toBeNull();
    const bscButton = within(dialog).getByRole('button', { name: /BSC/ });
    const solanaButton = within(dialog).getByRole('button', { name: /Solana/ });
    expect(bscButton.hasAttribute('disabled')).toBe(true);
    expect(solanaButton.hasAttribute('disabled')).toBe(true);
    expect(dialog.querySelector('.network-selection-status-row .loading-inline')).toBeTruthy();
    expect(document.querySelector('.swap-probe-card')).toBeNull();
  });

  it('shows a minimal header, blurred swap card, and reopenable network selector', async () => {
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

    const dialog = await screen.findByRole('dialog', { name: /Select network|选择网络/ });

    expect(screen.getByRole('banner')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'MuskSwap' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /请选择|Please select/ })).toBeTruthy();
    expect(screen.getByLabelText(/Language|语言/)).toBeTruthy();
    expect(document.querySelector('.top-actions .select-control')).toBeTruthy();
    expect(document.querySelector('.network-pending-locale')).toBeNull();
    expect(screen.queryByRole('navigation', { name: /Main navigation|主导航/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Connect Wallet|连接钱包/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Open navigation menu|打开导航菜单/ })).toBeNull();
    expect(document.querySelector('.network-pending-shell')).toBeTruthy();
    expect(document.querySelector('.swap-layout.network-pending-layout')).toBeTruthy();
    expect(document.querySelector('.swap-panel.network-pending-card.network-pending-blur')).toBeTruthy();
    expect(document.querySelector('.swap-probe-card')).toBeNull();

    fireEvent.click(within(dialog).getByRole('button', { name: /Close|关闭/ }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /Select network|选择网络/ })).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: /请选择|Please select/ }));
    const reopenedDialog = await screen.findByRole('dialog', { name: /Select network|选择网络/ });

    const bscButton = within(reopenedDialog).getByRole('button', { name: /BSC/ });
    const solanaButton = within(reopenedDialog).getByRole('button', { name: /Solana/ });
    expect(bscButton.querySelector('img')?.getAttribute('src')).toBe('/assets/chains/bnb.png');
    expect(solanaButton.querySelector('img')?.getAttribute('src')).toBe('/assets/chains/sol.svg');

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

    const dialog = await screen.findByRole('dialog', { name: /Select network|选择网络/ });
    fireEvent.click(within(dialog).getByRole('button', { name: /Solana/ }));

    expect(await screen.findByRole('button', { name: '连接钱包' }, { timeout: 5000 })).toBeTruthy();
    expect(screen.getByRole('button', { name: '选择网络' }).textContent).toContain('Solana');
    expect(startAppRpcSelection).not.toHaveBeenCalled();
  });

  it('shows the Solana swap state without loading the EVM runtime', async () => {
    Object.defineProperty(window, 'solana', {
      configurable: true,
      value: { isPhantom: true },
    });

    render(<AppShell />);

    expect(await screen.findByRole('button', { name: '连接钱包' }, { timeout: 5000 })).toBeTruthy();
    expect(screen.getByRole('button', { name: '选择网络' }).textContent).toContain('Solana');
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
