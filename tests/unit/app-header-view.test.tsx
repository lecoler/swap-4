import { fireEvent, render, screen } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import { NAV_ROUTES } from '../../src/app/routes';
import { AppHeaderView } from '../../src/shared/components/AppHeaderView';

const baseProps = {
  activeRoute: NAV_ROUTES[0],
  network: { label: 'Solana', iconSrc: '/assets/chains/sol.svg' },
  wallet: { label: 'Connect Wallet' },
  locale: 'en-US' as const,
  themeMode: 'light' as const,
  onNavigate: vi.fn(),
  onOpenNetwork: vi.fn(),
  onConnect: vi.fn(),
  onLocaleChange: vi.fn(),
  onThemeChange: vi.fn(),
};

describe('AppHeaderView', () => {
  it('renders the shared announcement bell between language and theme controls', () => {
    const onOpen = vi.fn();
    const { container } = render(
      <AppHeaderView
        {...baseProps}
        announcement={{ onOpen }}
      />,
    );

    const actions = container.querySelector('.top-actions');
    const bell = screen.getByRole('button', { name: '公告' });
    expect(actions?.children[2]).toBe(bell);
    fireEvent.click(bell);
    expect(onOpen).toHaveBeenCalledOnce();
  });

  it('can hide EVM-only liquidity navigation for Solana', () => {
    const { container } = render(<AppHeaderView {...baseProps} navRoutes={[NAV_ROUTES[0]]} />);

    expect(container.querySelector('a[href="/swap"]')).toBeTruthy();
    expect(container.querySelector('a[href="/liquidity"]')).toBeNull();
    expect(container.textContent).not.toContain('流动性');
  });

  it('keeps liquidity navigation available by default', () => {
    const { container } = render(<AppHeaderView {...baseProps} />);

    expect(container.querySelector('a[href="/liquidity"]')).toBeTruthy();
    expect(container.querySelector('a[href="/transactions"]')).toBeTruthy();
    expect(container.querySelector('a[href="/swap"] .route-nav-icon-swap')).toBeTruthy();
    expect(container.querySelector('a[href="/transactions"] .route-nav-icon-transactions')).toBeTruthy();
    const header = container.querySelector('.topbar');
    const bottomNav = container.querySelector('.mobile-bottom-nav');
    expect(bottomNav).toBeTruthy();
    expect(header?.contains(bottomNav!)).toBe(false);
    expect(container.querySelector('.mobile-nav-drawer')).toBeNull();
  });

  it('uses the provided first route as the brand target', () => {
    const onNavigate = vi.fn();
    render(<AppHeaderView {...baseProps} navRoutes={[NAV_ROUTES[0]]} onNavigate={onNavigate} />);

    fireEvent.click(screen.getByLabelText('MuskSwap'));

    expect(onNavigate).toHaveBeenCalledWith(NAV_ROUTES[0]);
  });

  it('uses the canonical brand logo asset', () => {
    const { container } = render(<AppHeaderView {...baseProps} />);

    expect(container.querySelector('img.brand-mark')?.getAttribute('src')).toBe('/logo.webp');
  });

  it('renders the shared theme action between language and wallet controls', () => {
    const onThemeChange = vi.fn();
    const { container } = render(<AppHeaderView {...baseProps} onThemeChange={onThemeChange} />);

    const actions = container.querySelector('.top-actions');
    const themeButton = screen.getByRole('button', { name: /Switch to dark mode|切换到深色模式/ });
    expect(actions?.children[2]).toBe(themeButton);

    fireEvent.click(themeButton);
    expect(onThemeChange).toHaveBeenCalledWith('dark');
  });
});
