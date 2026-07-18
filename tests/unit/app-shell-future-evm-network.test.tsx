import { fireEvent, render, screen, waitFor, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readUserPreferences } from '../../src/shared/preferences/user-preferences';

type Eip1193Request = (args: { method: string; params?: unknown[] | Record<string, unknown> }) => Promise<unknown>;

function installEthereumProvider(request: Eip1193Request, exposed: Record<string, unknown> = {}) {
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

describe('AppShell future EVM network selection', () => {
  beforeEach(() => {
    vi.resetModules();
    localStorage.clear();
    window.history.replaceState(null, '', '/swap');
    Object.defineProperty(window, 'solana', {
      configurable: true,
      value: { isPhantom: true },
    });
  });

  afterEach(() => {
    vi.doUnmock('../../src/config/networks');
    vi.doUnmock('../../src/ecosystems/evm/pages/swap/SwapPage');
    vi.doUnmock('../../src/ecosystems/evm/runtime/rpc-selection-runtime');
    vi.restoreAllMocks();
    Object.defineProperty(window, 'ethereum', { configurable: true, value: undefined });
    Object.defineProperty(window, 'solana', { configurable: true, value: undefined });
  });

  it('enters EVM with the selected future ETH chain instead of falling back to BSC', async () => {
    const request = vi.fn(async ({ method }) => {
      if (method === 'eth_chainId') return '0x38';
      return null;
    }) as Eip1193Request;
    installEthereumProvider(request, { chainId: '0x38' });

    vi.doMock('../../src/ecosystems/evm/pages/swap/SwapPage', () => ({
      SwapPage: () => <section aria-label="swap-page" />,
    }));
    vi.doMock('../../src/ecosystems/evm/runtime/rpc-selection-runtime', () => ({
      startAppRpcSelection: vi.fn(async () => undefined),
      startAppRpcStartupSelection: vi.fn(async ({ chainId }: { chainId?: number }) => ({
        chainId: chainId ?? 56,
        timedOut: false,
      })),
    }));
    vi.doMock('../../src/config/networks', async () => {
      const actual = await vi.importActual<typeof import('../../src/config/networks')>('../../src/config/networks');
      const networks: import('../../src/config/networks').SelectableNetwork[] = [
        { networkKind: 'evm', key: 'ethereum', name: 'ETH', chainId: 1, iconSrc: '/assets/chains/ethereum.png' },
        { networkKind: 'evm', key: 'bsc', name: 'BSC', chainId: 56, iconSrc: '/assets/chains/bnb.png' },
        { networkKind: 'solana', key: 'solana', name: 'Solana', iconSrc: '/assets/chains/sol.svg' },
      ];
      return {
        ...actual,
        SELECTABLE_NETWORKS: networks,
        getSelectableNetworks: () => [...networks],
        getSelectableEvmNetworks: () =>
          networks.filter(
            (item): item is import('../../src/config/networks').SelectableEvmNetwork => item.networkKind === 'evm',
          ),
        getSelectableEvmChainIds: () => [1, 56],
        isSelectableEvmChainId: (chainId: number) => chainId === 1 || chainId === 56,
      };
    });

    const { AppShell: MockedAppShell } = await import('../../src/app/layout/AppShell');
    render(<MockedAppShell />);

    const dialog = await screen.findByRole('dialog', { name: /Select network|选择网络/ });
    fireEvent.click(within(dialog).getByRole('button', { name: /ETH/ }));

    expect(await screen.findByLabelText('swap-page')).toBeTruthy();
    await waitFor(() => expect(readUserPreferences().navigation.selectedEvmChainId).toBe(1));
  });
});
