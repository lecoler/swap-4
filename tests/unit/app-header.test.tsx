import { fireEvent, render, screen, within } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import type { AppChain } from '../../src/ecosystems/evm/config/chains';
import { APP_ROUTES } from '../../src/app/routes';
import { AppHeader } from '../../src/ecosystems/evm/layout/AppHeader';
import type { WalletState } from '../../src/ecosystems/evm/domains/wallet/wallet-types';

const chains: AppChain[] = [
  {
    id: 56,
    key: 'bsc',
    name: 'BSC',
    geckoNetwork: 'bsc',
    feeConfigVersion: '7',
    expectedBlockTimeMs: 450,
    nativeCurrency: { name: 'BNB', symbol: 'BNB', decimals: 18 },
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

const themeProps = {
  themeMode: 'light' as const,
  onThemeChange: vi.fn(),
};

describe('AppHeader', () => {
  it('renders the announcement bell between language and theme controls', () => {
    const onOpen = vi.fn();
    const { container } = render(
      <AppHeader
        {...themeProps}
        activeRoute={APP_ROUTES[0]}
        chains={chains}
        chainId={56}
        wallets={[]}
        locale="zh-CN"
        announcement={{ onOpen }}
        onNavigate={vi.fn()}
        onOpenNetwork={vi.fn()}
        onConnect={vi.fn()}
        onLocaleChange={vi.fn()}
      />,
    );

    const actions = container.querySelector('.top-actions');
    const bell = screen.getByRole('button', { name: '公告' });
    expect(actions?.children[2]).toBe(bell);
    fireEvent.click(bell);
    expect(onOpen).toHaveBeenCalledOnce();
  });

  it('renders a language dropdown and changes locale', () => {
    const onLocaleChange = vi.fn();
    render(
      <AppHeader
        {...themeProps}
        activeRoute={APP_ROUTES[0]}
        chains={chains}
        chainId={56}
        wallets={[]}
        locale="zh-CN"
        onNavigate={vi.fn()}
        onOpenNetwork={vi.fn()}
        onConnect={vi.fn()}
        onLocaleChange={onLocaleChange}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: '语言' }));
    expect(screen.getByRole('option', { name: '한국어' })).toBeTruthy();
    expect(screen.getByRole('option', { name: '日本語' })).toBeTruthy();
    fireEvent.click(screen.getByRole('option', { name: '繁體中文' }));

    expect(onLocaleChange).toHaveBeenCalledWith('zh-TW');
  });

  it('uses icon chevrons instead of text chevrons', () => {
    render(
      <AppHeader
        {...themeProps}
        activeRoute={APP_ROUTES[0]}
        chains={chains}
        chainId={56}
        wallets={[]}
        locale="zh-CN"
        onNavigate={vi.fn()}
        onOpenNetwork={vi.fn()}
        onConnect={vi.fn()}
        onLocaleChange={vi.fn()}
      />,
    );

    expect(document.querySelectorAll('.chevron-icon').length).toBeGreaterThan(0);
    expect(screen.queryByText('⌄')).toBeNull();
  });

  it('renders the canonical png brand logo and text wordmark', () => {
    render(
      <AppHeader
        {...themeProps}
        activeRoute={APP_ROUTES[0]}
        chains={chains}
        chainId={56}
        wallets={[]}
        locale="zh-CN"
        onNavigate={vi.fn()}
        onOpenNetwork={vi.fn()}
        onConnect={vi.fn()}
        onLocaleChange={vi.fn()}
      />,
    );

    const brand = screen.getByLabelText('MuskSwap');
    expect(brand.querySelector('img.brand-mark')?.getAttribute('src')).toBe('/logo.webp');
    expect(brand.querySelector('.brand-title')?.textContent).toBe('MuskSwap');
    expect(brand.querySelector('.brand-title-image')).toBeNull();
  });

  it('shows wallet logo and address when connected', () => {
    render(
      <AppHeader
        {...themeProps}
        activeRoute={APP_ROUTES[0]}
        chains={chains}
        chainId={56}
        wallet={wallet}
        wallets={[]}
        locale="zh-CN"
        onNavigate={vi.fn()}
        onOpenNetwork={vi.fn()}
        onConnect={vi.fn()}
        onLocaleChange={vi.fn()}
      />,
    );

    const walletButton = screen.getByRole('button', { name: /0x1111/ });
    expect(walletButton.querySelector('.wallet-action-icon')).toBeTruthy();
    expect(walletButton.querySelector('.wallet-action-label-mobile')?.textContent).toBe('...1111');
  });

  it('shows a network mismatch label when wallet chain differs from the app chain', () => {
    render(
      <AppHeader
        {...themeProps}
        activeRoute={APP_ROUTES[0]}
        chains={chains}
        chainId={56}
        wallet={{ ...wallet, chainId: 1 }}
        wallets={[]}
        locale="zh-CN"
        onNavigate={vi.fn()}
        onOpenNetwork={vi.fn()}
        onConnect={vi.fn()}
        onLocaleChange={vi.fn()}
      />,
    );

    const mismatchButton = screen.getByRole('button', { name: '网络不一致' });
    expect(mismatchButton).toBeTruthy();
    expect(screen.getByText('网络不一致')).toBeTruthy();
    expect(mismatchButton.querySelector('.network-warning-icon')).toBeTruthy();
    expect(mismatchButton.querySelector('.network-warning-icon [data-shape="triangle"]')).toBeTruthy();
    expect(mismatchButton.querySelector('img.asset-icon')).toBeNull();
  });

  it('renders desktop routes and a compact mobile bottom navigation', () => {
    render(
      <AppHeader
        {...themeProps}
        activeRoute={APP_ROUTES[0]}
        chains={chains}
        chainId={56}
        wallets={[]}
        locale="zh-CN"
        onNavigate={vi.fn()}
        onOpenNetwork={vi.fn()}
        onConnect={vi.fn()}
        onLocaleChange={vi.fn()}
      />,
    );

    expect(screen.queryAllByRole('link', { name: '交易' })).toHaveLength(2);
    expect(screen.queryAllByRole('link', { name: '流动性' })).toHaveLength(2);
    expect(screen.queryAllByRole('link', { name: /Transaction records|交易记录/ })).toHaveLength(2);
    const bottomNav = document.querySelector<HTMLElement>('.mobile-bottom-nav');
    const header = document.querySelector<HTMLElement>('.topbar');
    expect(bottomNav).toBeTruthy();
    expect(header?.contains(bottomNav!)).toBe(false);
    expect(within(bottomNav!).getByRole('link', { name: '交易' }).getAttribute('aria-current')).toBe('page');
    expect(within(bottomNav!).getByRole('link', { name: '交易' }).querySelector('.route-nav-icon-swap')).toBeTruthy();
    expect(within(bottomNav!).getByRole('link', { name: '流动性' }).querySelector('.route-nav-icon-liquidity')).toBeTruthy();
    expect(within(bottomNav!).getByRole('link', { name: /Transaction records|交易记录/ }).querySelector('.route-nav-icon-transactions')).toBeTruthy();
    expect(document.querySelector('.mobile-menu-button')).toBeNull();
    expect(document.querySelector('.mobile-nav-drawer')).toBeNull();
    expect(document.querySelector('.mobile-route-select')).toBeNull();
    expect(screen.queryByRole('link', { name: '资产' })).toBeNull();
    expect(screen.queryByRole('link', { name: '记录' })).toBeNull();
  });

  it('navigates from the mobile bottom navigation', () => {
    const onNavigate = vi.fn();
    render(
      <AppHeader
        {...themeProps}
        activeRoute={APP_ROUTES[0]}
        chains={chains}
        chainId={56}
        wallets={[]}
        locale="zh-CN"
        onNavigate={onNavigate}
        onOpenNetwork={vi.fn()}
        onConnect={vi.fn()}
        onLocaleChange={vi.fn()}
      />,
    );

    const bottomNav = document.querySelector<HTMLElement>('.mobile-bottom-nav');
    if (!bottomNav) throw new Error('mobile bottom navigation should exist');
    fireEvent.click(within(bottomNav).getByRole('link', { name: '流动性' }));

    expect(onNavigate).toHaveBeenCalledWith(expect.objectContaining({ id: 'liquidity' }));
  });

  it('uses clean path navigation without hash fragments', () => {
    const onNavigate = vi.fn();
    render(
      <AppHeader
        {...themeProps}
        activeRoute={APP_ROUTES[0]}
        chains={chains}
        chainId={56}
        wallets={[]}
        locale="zh-CN"
        onNavigate={onNavigate}
        onOpenNetwork={vi.fn()}
        onConnect={vi.fn()}
        onLocaleChange={vi.fn()}
      />,
    );

    const liquidityLink = screen.getAllByRole('link', { name: '流动性' })[0] as HTMLAnchorElement;
    expect(liquidityLink.getAttribute('href')).toBe('/liquidity');
    fireEvent.click(liquidityLink);
    expect(onNavigate).toHaveBeenCalledWith(expect.objectContaining({ id: 'liquidity' }));
  });
});
