import { render, screen } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import { AppRuntimeLoader } from '../../src/app/layout/AppRuntimeLoader';
import { AppStateShell } from '../../src/app/layout/AppStateShell';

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
    expect(container.querySelector('img.brand-mark')?.getAttribute('src')).toBe('/logo.png');
    expect(screen.queryByRole('heading', { name: /Loading trading interface|正在加载交易界面/ })).toBeNull();
    expect(container.querySelector('.app-runtime-loader-svg .m-loader-pulse')).toBeTruthy();
    expect(container.querySelector('.app-runtime-loader-meter')).toBeTruthy();
  });
});
