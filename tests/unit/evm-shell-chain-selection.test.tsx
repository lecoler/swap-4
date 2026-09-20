import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EvmShell } from '../../src/ecosystems/evm/EvmShell';
import { storeWalletId } from '../../src/ecosystems/evm/domains/wallet/wallet-persistence';
import type { Eip1193Provider, WalletState } from '../../src/ecosystems/evm/domains/wallet/wallet-types';
import { readUserPreferences } from '../../src/shared/preferences/user-preferences';

vi.mock('../../src/ecosystems/evm/features/swap/page/SwapPage', () => ({
  SwapPage: ({ chainId, wallet }: { chainId: number; wallet?: WalletState; }) => (
    <section aria-label="chain-context" data-chain-id={chainId} data-wallet-chain-id={wallet?.chainId ?? ''} data-wallet-account={wallet?.account ?? ''} />
  ),
}));
vi.mock('../../src/ecosystems/evm/runtime/rpc-selection-runtime', () => ({
  refreshAppRpcSelection: vi.fn(async () => undefined),
  startAppRpcSelection: vi.fn(async () => undefined),
  startAppRpcStartupSelection: vi.fn(async ({ chainId }: { chainId: number; }) => ({ chainId, timedOut: false })),
}));

function installWallet(options: { reject?: boolean; deferFirstSwitch?: boolean; } = {}) {
  let chainId = 56;
  let reject = options.reject;
  let finishSwitch: (() => void) | undefined;
  const switches: number[] = [];
  const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
  const emit = (event: string, value: unknown) => listeners.get(event)?.forEach((listener) => listener(value));
  const provider: Eip1193Provider = {
    isMetaMask: true,
    selectedAddress: '0x1111111111111111111111111111111111111111',
    chainId: '0x38',
    request: vi.fn(async ({ method, params }) => {
      if (method === 'eth_chainId') return `0x${chainId.toString(16)}`;
      if (method === 'wallet_switchEthereumChain') {
        const nextChainId = Number.parseInt((params as { chainId: string; }[])[0].chainId, 16);
        switches.push(nextChainId);
        if (reject) throw Object.assign(new Error('User rejected network switch'), { code: 4001 });
        if (options.deferFirstSwitch && switches.length === 1) {
          await new Promise<void>((resolve) => { finishSwitch = resolve; });
        }
        chainId = nextChainId;
        provider.chainId = `0x${chainId.toString(16)}`;
        emit('chainChanged', provider.chainId);
      }
      return null;
    }) as Eip1193Provider['request'],
    on: (event, listener) => {
      const callbacks = listeners.get(event) ?? new Set();
      callbacks.add(listener);
      listeners.set(event, callbacks);
    },
    removeListener: (event, listener) => { listeners.get(event)?.delete(listener); },
  };
  vi.stubGlobal('ethereum', provider);
  return {
    switches,
    emit,
    release: () => finishSwitch?.(),
    accept: () => { reject = false; },
  };
}

async function chooseChain(name: string) {
  const existing = screen.queryByRole('dialog', { name: /选择网络|Select network/ });
  if (!existing) fireEvent.click(screen.getByRole('button', { name: /选择网络|网络不一致/ }));
  const dialog = await screen.findByRole('dialog', { name: /选择网络|Select network/ });
  fireEvent.click(within(dialog).getByRole('button', { name: new RegExp(`^${name}`) }));
}

async function expectContext(chainId: number, walletChainId: number) {
  await waitFor(() => {
    const context = screen.getByLabelText('chain-context');
    expect(context.getAttribute('data-chain-id')).toBe(String(chainId));
    expect(context.getAttribute('data-wallet-chain-id')).toBe(String(walletChainId));
  });
  expect(readUserPreferences().navigation.selectedEvmChainId).toBe(chainId);
}

describe('explicit EVM network intent during wallet restoration', () => {
  beforeEach(() => {
    localStorage.clear();
    window.history.replaceState(null, '', '/swap');
    storeWalletId('metamask');
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('keeps a manually selected Ethereum page and synchronizes the restored BSC wallet', async () => {
    const wallet = installWallet();
    render(<EvmShell initialChainId={1} initialChainSelectionRevision={1} />);
    await expectContext(1, 1);
    expect(wallet.switches).toEqual([1]);
  });

  it('preserves genuine passive startup restoration without requesting a switch', async () => {
    const wallet = installWallet();
    render(<EvmShell initialChainId={1} />);
    await expectContext(56, 56);
    expect(wallet.switches).toEqual([]);
  });

  it('opens a shared chain without switching the restored wallet automatically', async () => {
    const wallet = installWallet();
    window.history.replaceState(null, '', '/ethereum?o=0x1111111111111111111111111111111111111111');
    render(<EvmShell initialChainId={56} />);
    await expectContext(1, 56);
    expect(wallet.switches).toEqual([]);
    expect(window.location.pathname).toBe('/ethereum');
  });

  it('keeps a rejected target as a mismatch and can synchronize after another explicit selection', async () => {
    const wallet = installWallet({ reject: true });
    render(<EvmShell initialChainId={1} initialChainSelectionRevision={1} />);
    await expectContext(1, 56);
    expect(await screen.findByRole('button', { name: /网络不一致|Network mismatch/ })).toBeTruthy();
    wallet.accept();
    await chooseChain('Ethereum');
    await expectContext(1, 1);
    expect(wallet.switches).toEqual([1, 1]);
  });

  it('applies only the latest chain selected while restoration is switching the wallet', async () => {
    const wallet = installWallet({ deferFirstSwitch: true });
    render(<EvmShell initialChainId={1} initialChainSelectionRevision={1} />);
    await waitFor(() => expect(wallet.switches).toEqual([1]));
    await chooseChain('Base');
    await chooseChain('Arbitrum One');
    await act(async () => { wallet.release(); });
    await expectContext(42161, 42161);
    expect(wallet.switches).toEqual([1, 42161]);
    await act(async () => { wallet.emit('chainChanged', '0x1'); });
    await expectContext(42161, 42161);
  });

  it('serializes wallet switches across shell remounts and ignores the previous restore result', async () => {
    const wallet = installWallet({ deferFirstSwitch: true });
    const first = render(<EvmShell initialChainId={1} initialChainSelectionRevision={1} />);
    await waitFor(() => expect(wallet.switches).toEqual([1]));
    first.unmount();
    render(<EvmShell initialChainId={8453} initialChainSelectionRevision={2} />);
    await act(async () => { wallet.release(); });
    await expectContext(8453, 8453);
    expect(wallet.switches).toEqual([1, 8453]);
  });

  it('serializes rapid selections after the wallet is already connected', async () => {
    const wallet = installWallet({ deferFirstSwitch: true });
    render(<EvmShell initialChainId={56} />);
    await expectContext(56, 56);
    await chooseChain('Ethereum');
    await waitFor(() => expect(wallet.switches).toEqual([1]));
    await chooseChain('Base');
    await chooseChain('Arbitrum One');
    await act(async () => { wallet.release(); });
    await expectContext(42161, 42161);
    expect(wallet.switches).toEqual([1, 42161]);
  });

  it('treats a later return from Solana as a new explicit selection after a rejection', async () => {
    const wallet = installWallet({ reject: true });
    const first = render(<EvmShell initialChainId={1} initialChainSelectionRevision={1} />);
    await expectContext(1, 56);
    first.unmount();
    wallet.accept();
    render(<EvmShell initialChainId={8453} initialChainSelectionRevision={2} />);
    await expectContext(8453, 8453);
    expect(wallet.switches).toEqual([1, 8453]);
  });

  it('does not overwrite a newly selected wallet account when a chain request completes', async () => {
    const wallet = installWallet({ deferFirstSwitch: true });
    render(<EvmShell initialChainId={56} />);
    await expectContext(56, 56);
    await chooseChain('Ethereum');
    await waitFor(() => expect(wallet.switches).toEqual([1]));
    const account = '0x2222222222222222222222222222222222222222';
    await act(async () => { wallet.emit('accountsChanged', [account]); });
    await act(async () => { wallet.release(); });
    await expectContext(1, 1);
    expect(screen.getByLabelText('chain-context').getAttribute('data-wallet-account')).toBe(account);
    expect(wallet.switches).toEqual([1]);
  });

  it.each([{ accounts: ['0x2222222222222222222222222222222222222222'] }, { accounts: [] }, { accounts: null }, { accounts: undefined }])('observes account events before the restored wallet is published: $accounts', async ({ accounts }) => {
    const wallet = installWallet({ deferFirstSwitch: true });
    render(<EvmShell initialChainId={1} initialChainSelectionRevision={1} />);
    await waitFor(() => expect(wallet.switches).toEqual([1]));
    await act(async () => { wallet.emit('accountsChanged', accounts); });
    await act(async () => { wallet.release(); });
    await waitFor(() => {
      expect(screen.getByLabelText('chain-context').getAttribute('data-wallet-account')).toBe(accounts?.[0] ?? '');
    });
    expect(screen.getByLabelText('chain-context').getAttribute('data-chain-id')).toBe('1');
    expect(wallet.switches).toEqual([1]);
  });
});
