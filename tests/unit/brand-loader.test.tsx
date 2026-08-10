import { render, screen } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import { AppStateShell } from '../../src/app/layout/AppStateShell';
import { NetworkPendingShell } from '../../src/app/layout/NetworkPendingShell';
import { BrandLoader } from '../../src/shared/components/BrandLoader';

describe('BrandLoader', () => {
  it('renders the themed M loader without visible loading copy', () => {
    const { container } = render(
      <AppStateShell
        title="Loading trading interface"
        locale="zh-CN"
        onLocaleChange={vi.fn()}
        busy
        ariaLabel="Loading trading interface"
        stateClass="app-runtime-loader-state"
        showTitle={false}
      >
        <BrandLoader ariaLabel="Loading trading interface" />
      </AppStateShell>,
    );

    expect(screen.getByRole('status', { name: /Loading trading interface|正在加载交易界面/ })).toBeTruthy();
    expect(container.querySelector('img.brand-mark')?.getAttribute('src')).toBe('/logo.webp');
    expect(screen.queryByRole('heading', { name: /Loading trading interface|正在加载交易界面/ })).toBeNull();
    expect(container.querySelector('.brand-loader > svg .m-loader-pulse')).toBeTruthy();
    expect(container.querySelector('.brand-loader-meter')).toBeTruthy();
  });

  it('supports compact sizing without rendering the meter', () => {
    const { container } = render(
      <>
        <BrandLoader size={40} ariaLabel="Loading A" />
        <BrandLoader size={40} ariaLabel="Loading B" />
      </>,
    );
    const loaders = container.querySelectorAll<HTMLElement>('.brand-loader');
    expect(loaders).toHaveLength(2);
    expect(loaders[0]?.getAttribute('style')).toContain('--brand-loader-size: 40px');
    expect(container.querySelector('.brand-loader-meter')).toBeNull();
  });

  it('keeps the swap-card skeleton mounted while an ecosystem runtime loads', () => {
    const { container } = render(
      <NetworkPendingShell
        locale="zh-CN"
        runtimeLoading
        themeMode="light"
        onLocaleChange={vi.fn()}
        onThemeChange={vi.fn()}
        onSelectNetwork={vi.fn()}
      />,
    );

    expect(container.querySelector('.swap-panel.network-pending-card')).toBeTruthy();
    const layout = container.querySelector('.network-pending-layout')!;
    const runtimeLoader = container.querySelector('.network-pending-runtime-loader')!;
    expect(runtimeLoader.querySelector('.brand-loader')).toBeTruthy();
    expect(runtimeLoader.parentElement).toBe(container.querySelector('.network-pending-shell'));
    expect(layout.contains(runtimeLoader)).toBe(false);
    expect(screen.getByRole('button', { name: /Switch to dark mode|切换到深色模式/ })).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: /Select network|选择网络/ })).toBeNull();
  });
});
