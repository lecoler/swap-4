import { fireEvent, render, screen } from '@testing-library/preact';
import { useState } from 'preact/hooks';
import { describe, expect, it, vi } from 'vitest';
import { SwapSettingsDialog } from '../components/SwapSettingsDialog';
import { getGasSpeedOptions } from '../wallet/gas-speed';

const gasOptions = getGasSpeedOptions(56, '100000000');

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
          gasOptions={gasOptions}
          selectedGasSpeed="default"
          onClose={vi.fn()}
          onThemeChange={vi.fn()}
          onSlippage={(bps) => {
            setSlippageBps(bps);
            onSlippage(bps);
          }}
          onGasSpeedChange={vi.fn()}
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
        gasOptions={gasOptions}
        selectedGasSpeed="default"
        onClose={vi.fn()}
        onThemeChange={onThemeChange}
        onSlippage={vi.fn()}
        onGasSpeedChange={vi.fn()}
      />,
    );

    expect(screen.queryByText('跟随系统')).toBeNull();
    const darkModeSwitch = screen.getByRole('switch', { name: '深色模式' });
    expect(darkModeSwitch.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(darkModeSwitch);
    expect(onThemeChange).toHaveBeenCalledWith('dark');
  });

  it('shows gas speed controls above slippage and updates selection', () => {
    const onGasSpeedChange = vi.fn();
    const { container } = render(
      <SwapSettingsDialog
        open
        themeMode="light"
        slippageBps={100}
        gasOptions={getGasSpeedOptions(56)}
        selectedGasSpeed="fast"
        onClose={vi.fn()}
        onThemeChange={vi.fn()}
        onSlippage={vi.fn()}
        onGasSpeedChange={onGasSpeedChange}
      />,
    );

    const gasGroup = screen.getByRole('group', { name: '默认交易速度（GWEI）' });
    const slippageGroup = screen.getByRole('group', { name: '滑点上限' });
    expect(container.compareDocumentPosition(gasGroup) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(gasGroup.compareDocumentPosition(slippageGroup) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole('button', { name: '默认' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '快速 (6)' }).className).toContain('active');

    fireEvent.click(screen.getByRole('button', { name: '快速 (6)' }));

    expect(onGasSpeedChange).toHaveBeenCalledWith('fast');
  });

  it('shows gas speed help popover while the question icon is hovered', () => {
    render(
      <SwapSettingsDialog
        open
        themeMode="light"
        slippageBps={100}
        gasOptions={gasOptions}
        selectedGasSpeed="default"
        onClose={vi.fn()}
        onThemeChange={vi.fn()}
        onSlippage={vi.fn()}
        onGasSpeedChange={vi.fn()}
      />,
    );

    expect(screen.queryByRole('tooltip')).toBeNull();

    const helpButton = screen.getByRole('button', { name: '默认交易速度说明' });
    expect(helpButton.querySelector('.help-circle-icon')).toBeTruthy();
    fireEvent.mouseEnter(helpButton);

    expect(screen.getByRole('tooltip').textContent).toContain('GWEI 越高 = 速度越快 = 费用越高');

    fireEvent.mouseLeave(helpButton);

    expect(screen.queryByRole('tooltip')).toBeNull();
  });
});
