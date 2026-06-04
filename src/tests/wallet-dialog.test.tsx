import { fireEvent, render, screen } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import type { Eip1193Provider, WalletTarget } from '../wallet/wallet-types';
import { WalletDialog } from '../components/WalletDialog';

const provider: Eip1193Provider = {
  request: async <T = unknown>() => '0x1' as T,
};

const wallets: WalletTarget[] = [
  {
    id: 'metamask',
    label: 'MetaMask',
    provider,
    injected: true,
  },
  {
    id: 'binance',
    label: 'Binance',
    provider,
    injected: true,
    mobileExchangeApp: true,
  },
];

describe('WalletDialog', () => {
  it('renders wallet cards and selects a wallet', () => {
    const onSelect = vi.fn();
    render(<WalletDialog open wallets={wallets} onClose={vi.fn()} onSelect={onSelect} />);

    expect(screen.getByText('注入')).toBeTruthy();
    expect(screen.getByText('交易所')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /MetaMask/ }));

    expect(onSelect).toHaveBeenCalledWith(wallets[0]);
  });

  it('renders an empty state when no wallet is detected', () => {
    render(<WalletDialog open wallets={[]} onClose={vi.fn()} onSelect={vi.fn()} />);

    expect(screen.getByText('未检测到可用钱包，请在钱包 App 或浏览器插件环境中打开。')).toBeTruthy();
    expect(screen.getByText('请确认你正在使用可信钱包环境。')).toBeTruthy();
  });
});
