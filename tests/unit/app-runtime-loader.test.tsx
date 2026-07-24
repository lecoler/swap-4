import { render, screen } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import { AppRuntimeLoader } from '../../src/app/layout/AppRuntimeLoader';
import { AppStateShell } from '../../src/app/layout/AppStateShell';
import { NetworkPendingShell } from '../../src/app/layout/NetworkPendingShell';

describe('AppRuntimeLoader', () => {
  it('replaces the trading-interface loading text with a themed M loader', () => {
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
        <AppRuntimeLoader />
      </AppStateShell>,
    );

    expect(screen.getByRole('status', { name: /Loading trading interface|正在加载交易界面/ })).toBeTruthy();
    expect(container.querySelector('img.brand-mark')?.getAttribute('src')).toBe('/logo.webp');
    expect(screen.queryByRole('heading', { name: /Loading trading interface|正在加载交易界面/ })).toBeNull();
    expect(container.querySelector('.app-runtime-loader-svg .m-loader-pulse')).toBeTruthy();
    expect(container.querySelector('.app-runtime-loader-meter')).toBeTruthy();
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
    expect(container.querySelector('.network-pending-runtime-loader .app-runtime-loader')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Switch to dark mode|切换到深色模式/ })).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: /Select network|选择网络/ })).toBeNull();
  });
});
