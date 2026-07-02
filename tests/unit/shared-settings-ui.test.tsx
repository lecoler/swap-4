import { fireEvent, render, screen } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import { SwapSettingsDialogView } from '../../src/shared/components/swap';

describe('shared settings UI', () => {
  it('renders speed, slippage, theme, and optional toggle settings', () => {
    const onSpeed = vi.fn();
    const onSlippage = vi.fn();
    const onTheme = vi.fn();
    const onAuto = vi.fn();
    const onGasSaving = vi.fn();
    const onFast = vi.fn();

    render(
      <SwapSettingsDialogView
        open
        themeMode="light"
        slippageBps={100}
        speedSetting={{
          title: '优先费',
          options: [
            { key: 'default', label: '默认' },
            { key: 'fast', label: '快速' },
          ],
          selectedKey: 'default',
          onChange: onSpeed,
        }}
        gasSavingSetting={{ enabled: false, onChange: onGasSaving }}
        fastModeSetting={{ enabled: false, onChange: onFast }}
        onClose={vi.fn()}
        onThemeChange={onTheme}
        onSlippage={onSlippage}
        onAutoSlippageChange={onAuto}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: '快速' }));
    fireEvent.click(screen.getByRole('button', { name: '0.5%' }));
    fireEvent.click(screen.getByRole('switch', { name: '深色模式' }));
    fireEvent.click(screen.getByRole('switch', { name: '节省 Gas' }));
    fireEvent.click(screen.getByRole('switch', { name: '极速模式' }));
    fireEvent.click(screen.getByRole('button', { name: '自动' }));

    expect(onSpeed).toHaveBeenCalledWith('fast');
    expect(onSlippage).toHaveBeenCalledWith(50);
    expect(onTheme).toHaveBeenCalledWith('dark');
    expect(onGasSaving).toHaveBeenCalledWith(true);
    expect(onFast).toHaveBeenCalledWith(true);
    expect(onAuto).toHaveBeenCalledWith(true);
  });
});
