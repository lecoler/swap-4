import { fireEvent, render, screen } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import type { AppChain } from '../config/chains';
import { APP_ROUTES } from '../app/routes';
import { AppHeader } from '../layout/AppHeader';
import type { WalletState } from '../wallet/wallet-types';

const chains: AppChain[] = [
  {
    id: 56,
    key: 'bsc',
    name: 'BNB Chain',
    geckoNetwork: 'bsc',
    feeConfigVersion: '7',
    nativeCurrency: { name: 'BNB', symbol: 'BNB', decimals: 18 },
    rpcUrls: ['https://bsc.example'],
  },
];

const wallet: WalletState = {
  walletId: 'metamask',
  account: '0x1111111111111111111111111111111111111111',
  chainId: 56,
  provider: {
    request: async <T = unknown>() => '0x1' as T,
  },
};

describe('AppHeader', () => {
  it('renders a language dropdown and changes locale', () => {
    const onLocaleChange = vi.fn();
    render(
      <AppHeader
        activeRoute={APP_ROUTES[0]}
        chains={chains}
        chainId={56}
        wallets={[]}
        themeMode="system"
        locale="zh-CN"
        onOpenNetwork={vi.fn()}
        onConnect={vi.fn()}
        onOpenHistory={vi.fn()}
        onThemeChange={vi.fn()}
        onLocaleChange={onLocaleChange}
      />,
    );

    fireEvent.change(screen.getByLabelText('语言'), { target: { value: 'zh-TW' } });

    expect(onLocaleChange).toHaveBeenCalledWith('zh-TW');
  });

  it('uses icon chevrons instead of text chevrons', () => {
    render(
      <AppHeader
        activeRoute={APP_ROUTES[0]}
        chains={chains}
        chainId={56}
        wallets={[]}
        themeMode="system"
        locale="zh-CN"
        onOpenNetwork={vi.fn()}
        onConnect={vi.fn()}
        onOpenHistory={vi.fn()}
        onThemeChange={vi.fn()}
        onLocaleChange={vi.fn()}
      />,
    );

    expect(document.querySelectorAll('.chevron-icon').length).toBeGreaterThan(0);
    expect(screen.queryByText('⌄')).toBeNull();
  });

  it('renders the image brand logo', () => {
    render(
      <AppHeader
        activeRoute={APP_ROUTES[0]}
        chains={chains}
        chainId={56}
        wallets={[]}
        themeMode="system"
        locale="zh-CN"
        onOpenNetwork={vi.fn()}
        onConnect={vi.fn()}
        onOpenHistory={vi.fn()}
        onThemeChange={vi.fn()}
        onLocaleChange={vi.fn()}
      />,
    );

    const brand = screen.getByLabelText('MomoSwap');
    expect(brand.querySelector('img.brand-mark')).toBeTruthy();
  });

  it('shows wallet logo and address when connected', () => {
    render(
      <AppHeader
        activeRoute={APP_ROUTES[0]}
        chains={chains}
        chainId={56}
        wallet={wallet}
        wallets={[]}
        themeMode="system"
        locale="zh-CN"
        onOpenNetwork={vi.fn()}
        onConnect={vi.fn()}
        onOpenHistory={vi.fn()}
        onThemeChange={vi.fn()}
        onLocaleChange={vi.fn()}
      />,
    );

    const walletButton = screen.getByRole('button', { name: /0x1111/ });
    expect(walletButton.querySelector('.wallet-action-icon')).toBeTruthy();
  });

  it('opens history from the navigation instead of navigating to a page', () => {
    const onOpenHistory = vi.fn();
    render(
      <AppHeader
        activeRoute={APP_ROUTES[0]}
        chains={chains}
        chainId={56}
        wallets={[]}
        themeMode="system"
        locale="zh-CN"
        onOpenNetwork={vi.fn()}
        onConnect={vi.fn()}
        onOpenHistory={onOpenHistory}
        onThemeChange={vi.fn()}
        onLocaleChange={vi.fn()}
      />,
    );

    fireEvent.click(screen.getAllByRole('button', { name: '记录' })[0]);

    expect(onOpenHistory).toHaveBeenCalledOnce();
  });
});
