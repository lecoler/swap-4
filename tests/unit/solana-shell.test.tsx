import { fireEvent, render, screen, waitFor, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SolanaShell } from '../../src/ecosystems/solana/SolanaShell';
import { getStoredSolanaWalletId } from '../../src/ecosystems/solana/domains/wallet-persistence';
import { readUserPreferences } from '../../src/shared/preferences/user-preferences';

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

vi.mock('../../src/shared/components/SiteFooter', () => ({
  SiteFooter: () => <footer data-testid="solana-site-footer">footer</footer>,
}));

const publicKey = { toBase58: () => '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgZGH' };

describe('SolanaShell', () => {
  beforeEach(() => {
    localStorage.clear();
    window.history.replaceState(null, '', '/swap');
    Object.defineProperty(window, 'solana', {
      configurable: true,
      value: {
        isPhantom: true,
        publicKey,
        connect: vi.fn(async () => ({ publicKey })),
        disconnect: vi.fn(),
      },
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(window, 'solana', {
      configurable: true,
      value: undefined,
    });
  });

  it('renders the Solana swap shell disconnected', () => {
    render(<SolanaShell />);

    expect(screen.getByRole('button', { name: '连接钱包' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: /Swap tokens|兑换/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: '选择网络' })).toBeTruthy();
  });

  it('reserves the footer slot without loading secondary footer content during startup', async () => {
    const { container } = render(<SolanaShell />);

    await vi.dynamicImportSettled();

    expect(container.querySelector('.site-footer-slot')).toBeTruthy();
    expect(screen.queryByTestId('solana-site-footer')).toBeNull();
  });

  it('persists theme changes from the Solana header action', () => {
    render(<SolanaShell />);

    fireEvent.click(screen.getByRole('button', { name: /Switch to dark mode|切换到深色模式/ }));

    expect(readUserPreferences().appearance.theme).toBe('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(screen.getByRole('button', { name: /Switch to light mode|切换到浅色模式/ })).toBeTruthy();
  });

  it('passes disconnected and connected Solana wallet context to transaction records', async () => {
    render(<SolanaShell />);

    const recordsLinks = screen.getAllByRole('link', { name: /Transaction records|交易记录/ });
    expect(recordsLinks).toHaveLength(2);
    const link = recordsLinks[0];
    fireEvent.click(link);

    const page = await screen.findByRole('region', { name: 'records-props' });
    expect(window.location.pathname).toBe('/transactions');
    expect(page.getAttribute('data-chain-id')).toBe('-1');
    expect(page.getAttribute('data-wallet-address')).toBe('');
    expect(screen.queryByRole('link', { name: /Liquidity|流动性/ })).toBeNull();

    fireEvent.click(within(page).getByRole('button', { name: 'open-record-wallet' }));
    const walletDialog = await screen.findByRole('dialog', { name: /Connect Wallet|连接钱包/ });
    fireEvent.click(within(walletDialog).getByRole('button', { name: /Phantom/ }));

    await waitFor(() => {
      expect(screen.getByRole('region', { name: 'records-props' }).getAttribute('data-wallet-address'))
        .toBe('7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgZGH');
    });
    fireEvent.click(screen.getByRole('button', { name: 'open-record-wallet' }));
    expect(await screen.findByRole('dialog', { name: /Wallet details|钱包详情/ })).toBeTruthy();
  });

  it('connects an injected Solana wallet and opens parity wallet details', async () => {
    render(<SolanaShell />);

    fireEvent.click(screen.getByRole('button', { name: '连接钱包' }));
    const walletDialog = await screen.findByRole('dialog', { name: /Connect Wallet|连接钱包/ });
    const phantomOption = within(walletDialog).getByRole('button', { name: /Phantom/ }) as HTMLButtonElement;
    expect(phantomOption.disabled).toBe(false);
    expect((within(walletDialog).getByRole('button', { name: /Backpack/ }) as HTMLButtonElement).disabled).toBe(true);
    expect((within(walletDialog).getByRole('button', { name: /Solflare/ }) as HTMLButtonElement).disabled).toBe(true);
    expect((within(walletDialog).getByRole('button', { name: /TokenPocket/ }) as HTMLButtonElement).disabled).toBe(true);
    expect((within(walletDialog).getByRole('button', { name: /Trust Wallet/ }) as HTMLButtonElement).disabled).toBe(true);
    expect((within(walletDialog).getByRole('button', { name: /Coinbase Wallet/ }) as HTMLButtonElement).disabled).toBe(true);
    expect((within(walletDialog).getByRole('button', { name: /Bitget/ }) as HTMLButtonElement).disabled).toBe(true);
    expect((within(walletDialog).getByRole('button', { name: /Solana Wallet/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(phantomOption);

    await waitFor(() => expect(screen.getByRole('button', { name: '7xKX...gZGH' })).toBeTruthy());
    const walletButton = screen.getByRole('button', { name: '7xKX...gZGH' });
    expect(walletButton.querySelector('.wallet-action-icon')?.getAttribute('src')).toBe('/assets/wallets/solana/phantom.svg');
    fireEvent.click(walletButton);

    const detailsDialog = await screen.findByRole('dialog', { name: /Wallet details|钱包详情/ });
    expect(detailsDialog.querySelector('.wallet-details-icon')?.getAttribute('src')).toBe('/assets/wallets/solana/phantom.svg');
    expect(within(detailsDialog).getByText('Phantom')).toBeTruthy();
    expect(within(detailsDialog).getByText('7xKX...gZGH')).toBeTruthy();
    expect(within(detailsDialog).getByText('Solana')).toBeTruthy();
    expect(within(detailsDialog).getByRole('button', { name: /Disconnect wallet|断开钱包/ })).toBeTruthy();
  });

  it('does not reconnect from wallet events after an explicit disconnect', async () => {
    const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
    const provider = (window as unknown as {
      solana: {
        disconnect: ReturnType<typeof vi.fn>;
        on: ReturnType<typeof vi.fn>;
        removeListener: ReturnType<typeof vi.fn>;
      };
    }).solana;
    const emit = (event: string, ...args: unknown[]) => {
      listeners.get(event)?.forEach((listener) => listener(...args));
    };
    provider.on = vi.fn((event: string, listener: (...args: unknown[]) => void) => {
      const eventListeners = listeners.get(event) ?? new Set();
      eventListeners.add(listener);
      listeners.set(event, eventListeners);
    });
    provider.removeListener = vi.fn((event: string, listener: (...args: unknown[]) => void) => {
      listeners.get(event)?.delete(listener);
    });
    provider.disconnect = vi.fn(() => {
      emit('accountChanged', publicKey);
      emit('connect', publicKey);
    });

    render(<SolanaShell />);

    fireEvent.click(screen.getByRole('button', { name: '连接钱包' }));
    fireEvent.click(await screen.findByRole('button', { name: /Phantom/ }));

    await waitFor(() => expect(screen.getByRole('button', { name: '7xKX...gZGH' })).toBeTruthy());
    await waitFor(() => expect(provider.on).toHaveBeenCalledWith('accountChanged', expect.any(Function)));
    fireEvent.click(screen.getByRole('button', { name: '7xKX...gZGH' }));
    const detailsDialog = await screen.findByRole('dialog', { name: /Wallet details|钱包详情/ });
    fireEvent.click(within(detailsDialog).getByRole('button', { name: /Disconnect wallet|断开钱包/ }));

    await waitFor(() => expect(screen.getByRole('button', { name: '连接钱包' })).toBeTruthy());
    expect(screen.queryByRole('button', { name: '7xKX...gZGH' })).toBeNull();
    expect(getStoredSolanaWalletId()).toBeUndefined();
    expect(provider.disconnect).toHaveBeenCalled();
  });
});
