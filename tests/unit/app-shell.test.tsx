import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from '../../src/app/layout/AppShell';
import { INJECTED_NETWORK_POLL_INTERVAL_MS } from '../../src/app/network/injected-network-monitor';
import {
  refreshAppRpcSelection,
  startAppRpcSelection,
  startAppRpcStartupSelection,
} from '../../src/ecosystems/evm/runtime/rpc-selection-runtime';
import { storeWalletId } from '../../src/ecosystems/evm/domains/wallet/wallet-persistence';
import type { Eip1193Provider } from '../../src/ecosystems/evm/domains/wallet/wallet-types';
import { readUserPreferences } from '../../src/shared/preferences/user-preferences';
import { storeChainId } from '../../src/ecosystems/evm/chain-persistence';

vi.mock('../../src/ecosystems/evm/features/swap/page/SwapPage', () => ({
  SwapPage: (props: { onPrimaryStaticContentReady?: () => void }) => (
    <section aria-label="swap-page">
      <button type="button" onClick={props.onPrimaryStaticContentReady}>mark-primary-static-ready</button>
    </section>
  ),
}));

vi.mock('../../src/shared/transaction-records/TransactionRecordsPage', () => ({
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
  refreshAppRpcSelection: vi.fn(async () => undefined),
  startAppRpcSelection: vi.fn(async () => undefined),
  startAppRpcStartupSelection: vi.fn(async ({ chainId }: { chainId?: number }) => ({
    chainId: chainId ?? 56,
    timedOut: false,
  })),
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
    vi.mocked(startAppRpcStartupSelection).mockClear();
    vi.mocked(refreshAppRpcSelection).mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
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

  it('opens a shared chain before wallet detection and keeps its route when the wallet is on another chain', async () => {
    window.history.replaceState(null, '', '/base?o=0x1111111111111111111111111111111111111111');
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

    await screen.findByLabelText('swap-page', {}, { timeout: 5000 });
    await screen.findByRole('button', { name: '0x1111...1111' }, { timeout: 5000 });
    expect(screen.getByRole('button', { name: '网络不一致' })).toBeTruthy();
    expect(readUserPreferences().navigation.selectedEvmChainId).toBe(8453);
    expect(window.location.pathname).toBe('/base');
    expect(request).not.toHaveBeenCalledWith(expect.objectContaining({ method: 'wallet_switchEthereumChain' }));
  });

  it.each([
    { pageName: 'BSC', pageChainId: 56, rejectSwitch: false },
    { pageName: 'Base', pageChainId: 8453, rejectSwitch: false },
    { pageName: 'BSC', pageChainId: 56, rejectSwitch: true },
  ])('keeps $pageName selected when connecting an Ethereum wallet (rejected: $rejectSwitch)', async ({ pageName, pageChainId, rejectSwitch }) => {
    let connected = false;
    let walletChainId = '0x1';
    const request = vi.fn(async ({ method, params }) => {
      if (method === 'eth_requestAccounts') {
        connected = true;
        return ['0x1111111111111111111111111111111111111111'];
      }
      if (method === 'eth_chainId') return connected ? walletChainId : null;
      if (method === 'wallet_switchEthereumChain') {
        if (rejectSwitch) throw { code: 4001 };
        walletChainId = (params as { chainId: string }[])[0].chainId;
      }
      return null;
    }) as Eip1193Provider['request'];
    installEthereumProvider(request);
    render(<AppShell />);
    await screen.findByLabelText('swap-page', {}, { timeout: 5000 });
    if (pageChainId !== 56) {
      fireEvent.click(screen.getByRole('button', { name: '选择网络' }));
      const networkDialog = await screen.findByRole('dialog', { name: /Select network|选择网络/ });
      fireEvent.click(within(networkDialog).getByRole('button', { name: /Base/ }));
    }
    fireEvent.click(screen.getByRole('button', { name: '连接钱包' }));
    const walletDialog = await screen.findByRole('dialog', { name: /Connect Wallet|连接钱包/ }, { timeout: 5000 });
    const walletOption = await within(walletDialog).findByRole<HTMLButtonElement>('button', { name: /MetaMask/ });
    await waitFor(() => expect(walletOption.disabled).toBe(false));
    fireEvent.click(walletOption);
    await screen.findByRole('button', { name: '0x1111...1111' }, { timeout: 5000 });
    if (!rejectSwitch) expect(screen.getByRole('button', { name: '选择网络' }).textContent).toContain(pageName);
    expect(request).toHaveBeenCalledWith({ method: 'wallet_switchEthereumChain', params: [{ chainId: `0x${pageChainId.toString(16)}` }] });
    await waitFor(() => expect(readUserPreferences().navigation.selectedEvmChainId).toBe(pageChainId));
    if (rejectSwitch) {
      expect(screen.getByRole('button', { name: /Network mismatch|网络不一致/ })).toBeTruthy();
      expect(await screen.findByRole('dialog', { name: /Select network|选择网络/ })).toBeTruthy();
    } else {
      expect(screen.queryByRole('dialog', { name: /Select network|选择网络/ })).toBeNull();
    }
  });

  it('does not switch or persist a connection after leaving the EVM shell during authorization', async () => {
    let finishAuthorization!: (accounts: string[]) => void;
    const request = vi.fn(async ({ method }) => {
      if (method === 'eth_requestAccounts') return new Promise<string[]>((resolve) => { finishAuthorization = resolve; });
      if (method === 'eth_chainId') return '0x1';
      return null;
    }) as Eip1193Provider['request'];
    installEthereumProvider(request);
    const { unmount } = render(<AppShell />);
    await screen.findByLabelText('swap-page');
    fireEvent.click(screen.getByRole('button', { name: '连接钱包' }));
    const walletDialog = await screen.findByRole('dialog', { name: /Connect Wallet|连接钱包/ });
    const walletOption = await within(walletDialog).findByRole<HTMLButtonElement>('button', { name: /MetaMask/ });
    await waitFor(() => expect(walletOption.disabled).toBe(false));
    fireEvent.click(walletOption);
    await waitFor(() => expect(finishAuthorization).toBeTypeOf('function'));
    unmount();
    await act(async () => { finishAuthorization(['0x1111111111111111111111111111111111111111']); });
    expect(vi.mocked(request).mock.calls.some(([args]) => args.method === 'wallet_switchEthereumChain')).toBe(false);
    expect(readUserPreferences().walletHints.lastEvmWalletId).toBeUndefined();
  });

  it('exposes every supported network in the EVM network selector', async () => {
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
    expect(screen.getByRole('button', { name: /Base/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Ethereum/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Solana/ })).toBeTruthy();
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

  it('adopts Base when the restored wallet is on Base', async () => {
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

    expect(await screen.findByLabelText('swap-page')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Network mismatch|网络不一致/ })).toBeNull();
    await waitFor(() => expect(readUserPreferences().navigation.selectedEvmChainId).toBe(8453));
    expect(screen.getByRole('button', { name: '选择网络' }).textContent).toContain('Base');
    expect(request).not.toHaveBeenCalledWith({ method: 'eth_accounts' });
    expect(request).not.toHaveBeenCalledWith({ method: 'wallet_switchEthereumChain' });
  });

  it('adopts Ethereum when the restored wallet is on Ethereum', async () => {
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

    expect(await screen.findByLabelText('swap-page')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Network mismatch|网络不一致/ })).toBeNull();
    await waitFor(() => expect(readUserPreferences().navigation.selectedEvmChainId).toBe(1));
    expect(screen.getByRole('button', { name: '选择网络' }).textContent).toContain('Ethereum');
    expect(request).not.toHaveBeenCalledWith({ method: 'eth_accounts' });
    expect(request).not.toHaveBeenCalledWith({ method: 'wallet_switchEthereumChain' });
  });

  it('reruns rpc selection after the wallet emits a supported chain change', async () => {
    storeWalletId('metamask');
    const listeners: Record<string, (value: unknown) => void> = {};
    const request = vi.fn(async ({ method }) => {
      if (method === 'eth_chainId') return '0x38';
      return null;
    }) as Eip1193Provider['request'];
    installEthereumProvider(request, {
      selectedAddress: '0x1111111111111111111111111111111111111111',
      chainId: '0x38',
      on: vi.fn((event: string, listener: (value: unknown) => void) => {
        listeners[event] = listener;
      }),
    });

    render(<AppShell />);
    await waitFor(() => expect(listeners.chainChanged).toBeTypeOf('function'));
    listeners.chainChanged?.('0x2105');

    await waitFor(() => expect(refreshAppRpcSelection).toHaveBeenCalledWith({ chainId: 8453 }));
  });

  it('persists theme changes from the EVM header action', async () => {
    const request = vi.fn(async ({ method }) => {
      if (method === 'eth_chainId') return '0x38';
      return null;
    }) as Eip1193Provider['request'];
    installEthereumProvider(request, { chainId: '0x38' });

    render(<AppShell />);

    expect(await screen.findByLabelText('swap-page')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Switch to dark mode|切换到深色模式/ }));

    expect(readUserPreferences().appearance.theme).toBe('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(screen.getByRole('button', { name: /Switch to light mode|切换到浅色模式/ })).toBeTruthy();
  });

  it('keeps stored BSC when the restored wallet chain is disabled', async () => {
    storeChainId(56);
    storeWalletId('metamask');
    const request = vi.fn(async ({ method }) => {
      if (method === 'eth_chainId') return '0x61';
      return null;
    }) as Eip1193Provider['request'];
    installEthereumProvider(request, {
      selectedAddress: '0x1111111111111111111111111111111111111111',
      chainId: '0x61',
    });

    render(<AppShell />);

    expect(await screen.findByLabelText('swap-page')).toBeTruthy();
    expect(await screen.findByRole('button', { name: /Network mismatch|网络不一致/ })).toBeTruthy();
    expect(readUserPreferences().navigation.selectedEvmChainId).toBe(56);
    const networkDialog = await screen.findByRole('dialog', { name: /Select network|选择网络/ });
    const firstItem = networkDialog.querySelector<HTMLButtonElement>('.network-selection-item');
    expect(firstItem?.textContent).toContain('BSC Testnet');
    expect(firstItem?.textContent).toContain('Chain ID 97');
    expect(firstItem?.querySelector('[data-shape="triangle"]')).toBeTruthy();
  });

  it('adopts a supported injected chain and clears stale wallet storage without requesting a connection', async () => {
    storeChainId(56);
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

    expect(await screen.findByLabelText('swap-page')).toBeTruthy();
    await waitFor(() => expect(readUserPreferences().walletHints.lastEvmWalletId).toBeUndefined());
    expect(readUserPreferences().navigation.selectedEvmChainId).toBe(1);
    expect(request).toHaveBeenCalledWith({ method: 'wallet_getPermissions' });
    expect(request).not.toHaveBeenCalledWith({ method: 'eth_requestAccounts' });
    expect(request).not.toHaveBeenCalledWith({ method: 'wallet_switchEthereumChain' });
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

    await waitFor(() => expect(readUserPreferences().walletHints.lastEvmWalletId).toBeUndefined());
    expect(request).toHaveBeenCalledWith({ method: 'wallet_getPermissions' });
    expect(request).not.toHaveBeenCalledWith({ method: 'eth_accounts' });
  });

  it('asks for a DApp browser when no wallet or injected network is readable', async () => {
    render(<AppShell />);

    expect(await screen.findByRole('heading', { name: /Please open with a DApp browser|请用 DApp 浏览器访问/ })).toBeTruthy();
    expect(screen.getByRole('banner')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'MuskSwap' })).toBeTruthy();
    expect(screen.getByLabelText(/Language|语言/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Retry|重试/ })).toBeTruthy();
    expect(startAppRpcSelection).not.toHaveBeenCalled();
  });

  it('enters EVM with the default chain when a provider exists but its chain is not readable yet', async () => {
    const request = vi.fn(async () => null) as Eip1193Provider['request'];
    installEthereumProvider(request);

    render(<AppShell />);

    expect(await screen.findByLabelText('swap-page')).toBeTruthy();
    expect(request).toHaveBeenCalledWith({ method: 'eth_chainId' });
    expect(screen.getByRole('button', { name: /Select network|选择网络/ }).textContent).toContain('BSC');
  });

  it('keeps probing every 1.5 seconds and stops after a late provider is detected', async () => {
    vi.useFakeTimers();
    render(<AppShell />);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByRole('heading', { name: /Please open with a DApp browser|请用 DApp 浏览器访问/ })).toBeTruthy();

    const requestMock = vi.fn(async ({ method }: { method: string }) => {
      if (method === 'eth_chainId') return '0x38';
      if (method === 'wallet_getPermissions') return [];
      return null;
    });
    const request = requestMock as Eip1193Provider['request'];
    installEthereumProvider(request);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(INJECTED_NETWORK_POLL_INTERVAL_MS);
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(startAppRpcStartupSelection).toHaveBeenCalledWith({ chainId: 56 });
    expect(screen.queryByRole('heading', { name: /Please open with a DApp browser|请用 DApp 浏览器访问/ })).toBeNull();
    const chainProbeCount = requestMock.mock.calls.filter(([args]) => args.method === 'eth_chainId').length;

    await act(async () => {
      await vi.advanceTimersByTimeAsync(INJECTED_NETWORK_POLL_INTERVAL_MS * 3);
    });
    expect(requestMock.mock.calls.filter(([args]) => args.method === 'eth_chainId')).toHaveLength(chainProbeCount);
  });

  it('keeps probing after a stored wallet hint until a real provider is injected', async () => {
    vi.useFakeTimers();
    storeWalletId('metamask');
    render(<AppShell />);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(startAppRpcStartupSelection).toHaveBeenCalledWith({ chainId: undefined });

    const requestMock = vi.fn(async ({ method }: { method: string }) => {
      if (method === 'eth_chainId') return '0x38';
      return null;
    });
    installEthereumProvider(requestMock as Eip1193Provider['request']);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(INJECTED_NETWORK_POLL_INTERVAL_MS);
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(requestMock).toHaveBeenCalledWith({ method: 'eth_chainId' });
    const chainProbeCount = requestMock.mock.calls.filter(([args]) => args.method === 'eth_chainId').length;

    await act(async () => {
      await vi.advanceTimersByTimeAsync(INJECTED_NETWORK_POLL_INTERVAL_MS * 3);
    });
    expect(requestMock.mock.calls.filter(([args]) => args.method === 'eth_chainId')).toHaveLength(chainProbeCount);
  });

  it('retries immediately from the DApp browser prompt', async () => {
    render(<AppShell />);
    expect(await screen.findByRole('heading', { name: /Please open with a DApp browser|请用 DApp 浏览器访问/ })).toBeTruthy();

    const request = vi.fn(async ({ method }) => {
      if (method === 'eth_chainId') return '0x38';
      return null;
    }) as Eip1193Provider['request'];
    installEthereumProvider(request, { chainId: '0x38' });
    fireEvent.click(screen.getByRole('button', { name: /Retry|重试/ }));

    expect(await screen.findByLabelText('swap-page')).toBeTruthy();
  });

  it('recovers immediately when an EIP-6963 provider is announced after startup', async () => {
    render(<AppShell />);
    expect(await screen.findByRole('heading', { name: /Please open with a DApp browser|请用 DApp 浏览器访问/ })).toBeTruthy();

    const provider = {
      chainId: '0x38',
      request: vi.fn(async () => '0x38'),
    };
    window.dispatchEvent(new CustomEvent('eip6963:announceProvider', {
      detail: {
        info: { uuid: 'late', name: 'Late Wallet', icon: '', rdns: 'late.wallet' },
        provider,
      },
    }));

    expect(await screen.findByLabelText('swap-page')).toBeTruthy();
  });

  it('defaults to the BSC app network when the injected wallet is on another EVM chain', async () => {
    const request = vi.fn(async ({ method }) => {
      if (method === 'eth_chainId') return '0x61';
      return null;
    }) as Eip1193Provider['request'];
    installEthereumProvider(request, {
      chainId: '0x61',
    });

    render(<AppShell />);

    expect(await screen.findByLabelText('swap-page')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Select network|选择网络/ }).textContent).toContain('BSC');
    expect(screen.getByRole('button', { name: /Connect Wallet|连接钱包/ })).toBeTruthy();
    expect(request).not.toHaveBeenCalledWith({ method: 'eth_accounts' });
    expect(request).not.toHaveBeenCalledWith({ method: 'wallet_switchEthereumChain' });
  });

  it('moves from wallet selection to network selection and shows the injected unsupported chain', async () => {
    const request = vi.fn(async ({ method }) => {
      if (method === 'eth_chainId') return '0x61';
      return null;
    }) as Eip1193Provider['request'];
    installEthereumProvider(request, {
      chainId: '0x61',
    });

    render(<AppShell />);

    expect(await screen.findByLabelText('swap-page')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Connect Wallet|连接钱包/ }));
    const walletDialog = await screen.findByRole('dialog', { name: /Connect Wallet|连接钱包/ });
    fireEvent.click(within(walletDialog).getByRole('button', { name: /Reselect network|重新选择网络/ }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /Connect Wallet|连接钱包/ })).toBeNull();
    });
    const networkDialog = await screen.findByRole('dialog', { name: /Select network|选择网络/ });
    await waitFor(() => {
      const firstItem = networkDialog.querySelector<HTMLButtonElement>('.network-selection-item');
      expect(firstItem?.textContent).toContain('BSC Testnet');
      expect(firstItem?.textContent).toContain('Chain ID 97');
      expect(firstItem?.disabled).toBe(true);
    });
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
    const icons = [...dialog.querySelectorAll<HTMLImageElement>('img.network-kind-icon')];
    expect(icons).toHaveLength(8);
    expect(bscButton.querySelector('img')?.getAttribute('src')).toBe('/assets/shared/bnb.png');
    expect(solanaButton.querySelector('img')?.getAttribute('src')).toBe('/assets/chains/sol.svg');
    expect(icons.every((icon) => icon.getAttribute('decoding') === 'async')).toBe(true);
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
    expect(bscButton.querySelector('img')?.getAttribute('src')).toBe('/assets/shared/bnb.png');
    expect(solanaButton.querySelector('img')?.getAttribute('src')).toBe('/assets/chains/sol.svg');

    fireEvent.click(bscButton);

    expect(await screen.findByLabelText('swap-page')).toBeTruthy();
    await waitFor(() => expect(readUserPreferences().navigation.selectedEvmChainId).toBe(56));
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

  it('keeps the branded loader visible until quick rpc selection settles', async () => {
    const request = vi.fn(async ({ method }) => {
      if (method === 'eth_chainId') return '0x38';
      return null;
    }) as Eip1193Provider['request'];
    installEthereumProvider(request, {
      chainId: '0x38',
    });

    let resolveStartupSelection: ((result: { chainId: number; timedOut: boolean }) => void) | undefined;
    vi.mocked(startAppRpcStartupSelection).mockImplementationOnce(() => new Promise((resolve) => {
      resolveStartupSelection = resolve;
    }));
    render(<AppShell />);

    await waitFor(() => expect(startAppRpcStartupSelection).toHaveBeenCalledWith({ chainId: 56 }));
    expect(screen.getByRole('status', { name: /Loading trading interface|正在加载交易界面/ })).toBeTruthy();
    expect(screen.queryByLabelText('swap-page')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Switch to dark mode|切换到深色模式/ }));
    expect(readUserPreferences().appearance.theme).toBe('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
    resolveStartupSelection?.({ chainId: 56, timedOut: false });
    expect(await screen.findByLabelText('swap-page')).toBeTruthy();
    expect(document.querySelector('.route-loading')).toBeNull();
    expect(screen.queryByText(/^(?:Loading|加载中)$/)).toBeNull();
    expect(startAppRpcSelection).not.toHaveBeenCalled();
  });

  it('starts the full rpc selection only after the primary static content settles', async () => {
    const request = vi.fn(async ({ method }) => {
      if (method === 'eth_chainId') return '0x38';
      return null;
    }) as Eip1193Provider['request'];
    installEthereumProvider(request, { chainId: '0x38' });

    render(<AppShell />);

    expect(await screen.findByLabelText('swap-page')).toBeTruthy();
    expect(startAppRpcSelection).not.toHaveBeenCalled();
    vi.useFakeTimers();
    vi.stubGlobal('requestIdleCallback', vi.fn((callback: IdleRequestCallback) => {
      callback({ didTimeout: false, timeRemaining: () => 50 });
      return 1;
    }));
    vi.stubGlobal('cancelIdleCallback', vi.fn());
    fireEvent.click(screen.getByRole('button', { name: 'mark-primary-static-ready' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_799);
    });
    expect(startAppRpcSelection).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
      await vi.advanceTimersByTimeAsync(0);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(startAppRpcSelection).toHaveBeenCalledWith({ chainId: 56 });
  });

  it('starts quick rpc selection while restoring a stored wallet', async () => {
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

    await waitFor(() => expect(startAppRpcStartupSelection).toHaveBeenCalledWith({ chainId: 56 }));
    await waitFor(() => expect(screen.getByRole('button', { name: '0x1111...1111' })).toBeTruthy());
  });
});
