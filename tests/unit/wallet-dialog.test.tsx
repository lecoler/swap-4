import { fireEvent, render, screen } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import type { Eip1193Provider, WalletTarget } from '../../src/ecosystems/evm/domains/wallet/wallet-types';
import { WalletDialog } from '../../src/ecosystems/evm/components/WalletDialog';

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
    const onReselectNetwork = vi.fn();
    render(
      <WalletDialog
        open
        wallets={wallets}
        onClose={vi.fn()}
        onReselectNetwork={onReselectNetwork}
        onSelect={onSelect}
      />,
    );

    expect(screen.getAllByText('连接').length).toBe(2);
    expect(screen.getAllByText('未检测').length).toBeGreaterThan(1);
    expect(screen.getByText('TokenPocket')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '重新选择网络' }));
    expect(onReselectNetwork).toHaveBeenCalledOnce();

    fireEvent.click(screen.getByRole('button', { name: /MetaMask/ }));

    expect(onSelect).toHaveBeenCalledWith(wallets[0]);
  });

  it('renders supported wallets when no wallet is detected', () => {
    const onSelect = vi.fn();
    render(
      <WalletDialog
        open
        wallets={[]}
        onClose={vi.fn()}
        onReselectNetwork={vi.fn()}
        onSelect={onSelect}
      />,
    );

    expect(screen.getByText('MetaMask')).toBeTruthy();
    expect(screen.getByText('TokenPocket')).toBeTruthy();
    expect(screen.getAllByText('未检测').length).toBeGreaterThan(1);
    expect(screen.getByText('请确认你正在使用可信钱包环境。')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /MetaMask/ }));

    expect(onSelect).not.toHaveBeenCalled();
  });
});
