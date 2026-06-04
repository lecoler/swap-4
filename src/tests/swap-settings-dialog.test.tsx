import { fireEvent, render, screen } from '@testing-library/preact';
import { useState } from 'preact/hooks';
import { describe, expect, it, vi } from 'vitest';
import { SwapSettingsDialog } from '../components/SwapSettingsDialog';

describe('SwapSettingsDialog', () => {
  it('updates slippage from preset and keeps custom percent editing stable', () => {
    const onSlippage = vi.fn();
    function Host() {
      const [slippageBps, setSlippageBps] = useState(120);
      return (
        <SwapSettingsDialog
          open
          themeMode="light"
          slippageBps={slippageBps}
          onClose={vi.fn()}
          onThemeChange={vi.fn()}
          onSlippage={(bps) => {
            setSlippageBps(bps);
            onSlippage(bps);
          }}
        />
      );
    }

    render(<Host />);

    fireEvent.click(screen.getByRole('button', { name: '1%' }));
    expect(onSlippage).toHaveBeenLastCalledWith(100);

    const customInput = screen.getByLabelText('自定义滑点') as HTMLInputElement;
    expect(customInput.placeholder).toBe('自定义');

    fireEvent.focus(customInput);
    fireEvent.input(customInput, { target: { value: '1' } });
    expect(customInput.value).toBe('1');
    expect(onSlippage).toHaveBeenLastCalledWith(100);

    fireEvent.input(customInput, { target: { value: '1.5' } });
    expect(customInput.value).toBe('1.5');
    expect(onSlippage).toHaveBeenLastCalledWith(150);

    fireEvent.input(customInput, { target: { value: '80' } });
    expect(onSlippage).toHaveBeenLastCalledWith(8000);
    expect(screen.getByText('滑点超过 50%，请确认可承受较大的价格波动。')).toBeTruthy();

    fireEvent.input(customInput, { target: { value: '90' } });
    expect(onSlippage).toHaveBeenLastCalledWith(8000);
    expect(screen.getByText('最大滑点为 80%。')).toBeTruthy();
  });

  it('switches dark mode from the settings toggle', () => {
    const onThemeChange = vi.fn();
    render(
      <SwapSettingsDialog
        open
        themeMode="light"
        slippageBps={100}
        onClose={vi.fn()}
        onThemeChange={onThemeChange}
        onSlippage={vi.fn()}
      />,
    );

    expect(screen.queryByText('跟随系统')).toBeNull();
    const darkModeSwitch = screen.getByRole('switch', { name: '深色模式' });
    expect(darkModeSwitch.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(darkModeSwitch);
    expect(onThemeChange).toHaveBeenCalledWith('dark');
  });
});
