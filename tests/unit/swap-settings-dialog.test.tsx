import { act, fireEvent, render, screen } from '@testing-library/preact';
import { useState } from 'preact/hooks';
import { describe, expect, it, vi } from 'vitest';
import { SwapSettingsDialog } from '../../src/ecosystems/evm/components/SwapSettingsDialog';
import { getGasSpeedOptions } from '../../src/ecosystems/evm/domains/wallet/gas-speed';

const gasOptions = getGasSpeedOptions(56, '100000000');
const defaultSettingsProps = {
  open: true,
  themeMode: 'light' as const,
  slippageBps: 100,
  gasOptions,
  selectedGasSpeed: 'default' as const,
  gasSavingEnabled: false,
  gasSavingDisabled: false,
  gasSavingUnsupported: false,
  onClose: vi.fn(),
  onThemeChange: vi.fn(),
  onSlippage: vi.fn(),
  onGasSpeedChange: vi.fn(),
  onGasSavingChange: vi.fn(),
};

describe('SwapSettingsDialog', () => {
  it('renders the recipient address setting only when the swap page opts in', () => {
    const onExpertModeChange = vi.fn();
    const { unmount } = render(
      <SwapSettingsDialog {...defaultSettingsProps} expertModeEnabled={false} onExpertModeChange={onExpertModeChange} />,
    );
    fireEvent.click(screen.getByRole('switch', { name: '接收地址' }));
    expect(onExpertModeChange).toHaveBeenCalledWith(true);
    unmount();

    render(<SwapSettingsDialog {...defaultSettingsProps} />);
    expect(screen.queryByRole('switch', { name: '接收地址' })).toBeNull();
  });

  it('disables the recipient address setting when the host marks it unavailable', () => {
    const onExpertModeChange = vi.fn();
    render(
      <SwapSettingsDialog
        {...defaultSettingsProps}
        expertModeEnabled={false}
        expertModeDisabled
        onExpertModeChange={onExpertModeChange}
      />,
    );

    const expertModeSwitch = screen.getByRole('switch', { name: '接收地址' });
    expect((expertModeSwitch as HTMLButtonElement).disabled).toBe(true);
    expect(expertModeSwitch.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(expertModeSwitch);
    expect(onExpertModeChange).not.toHaveBeenCalled();
  });

  it('explains the recipient address setting with a tooltip', async () => {
    render(
      <SwapSettingsDialog
        {...defaultSettingsProps}
        expertModeEnabled={false}
        onExpertModeChange={vi.fn()}
      />,
    );

    const helpButton = screen.getByRole('button', { name: '接收地址说明' });
    expect(helpButton.querySelector('.help-circle-icon')).toBeTruthy();
    fireEvent.mouseEnter(helpButton);

    expect((await screen.findByRole('tooltip')).textContent).toContain('允许指定其他接收钱包地址');
  });

  it('shows auto slippage only when host opts in', () => {
    const onAutoSlippageChange = vi.fn();
    const onSlippage = vi.fn();

    render(
      <SwapSettingsDialog
        {...defaultSettingsProps}
        autoSlippageEnabled={false}
        onAutoSlippageChange={onAutoSlippageChange}
        onSlippage={onSlippage}
      />,
    );

    expect(screen.getByRole('button', { name: '自动' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '0.5%' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '1%' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '5%' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '0.3%' })).toBeNull();
    expect(screen.queryByRole('button', { name: '2%' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '自动' }));
    expect(onAutoSlippageChange).toHaveBeenCalledWith(true);
    expect(onSlippage).not.toHaveBeenCalled();
  });

  it('hides auto slippage when host page does not opt in', () => {
    render(<SwapSettingsDialog {...defaultSettingsProps} />);

    expect(screen.queryByRole('button', { name: '自动' })).toBeNull();
    expect(screen.getByRole('button', { name: '0.5%' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '1%' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '5%' })).toBeTruthy();
  });

  it('turns off auto slippage when a manual option or custom input is used', () => {
    const onAutoSlippageChange = vi.fn();
    const onSlippage = vi.fn();

    render(
      <SwapSettingsDialog
        {...defaultSettingsProps}
        autoSlippageEnabled
        slippageBps={600}
        onAutoSlippageChange={onAutoSlippageChange}
        onSlippage={onSlippage}
      />,
    );

    const autoOption = screen.getByRole('button', { name: '自动' });
    expect(autoOption.className).toContain('active');
    expect(autoOption.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: '0.5%' }).getAttribute('aria-pressed')).toBe('false');
    expect((screen.getByLabelText('自定义滑点') as HTMLInputElement).value).toBe('');

    fireEvent.click(screen.getByRole('button', { name: '0.5%' }));
    expect(onAutoSlippageChange).toHaveBeenLastCalledWith(false);
    expect(onSlippage).toHaveBeenLastCalledWith(50);

    const customInput = screen.getByLabelText('自定义滑点') as HTMLInputElement;
    fireEvent.focus(customInput);
    fireEvent.input(customInput, { target: { value: '3' } });
    expect(onAutoSlippageChange).toHaveBeenLastCalledWith(false);
    expect(onSlippage).toHaveBeenLastCalledWith(300);
  });

  it('keeps the custom slippage input inside the mobile visual viewport', () => {
    const originalVisualViewport = Object.getOwnPropertyDescriptor(window, 'visualViewport');
    const originalScrollIntoView = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollIntoView');
    const originalRequestAnimationFrame = Object.getOwnPropertyDescriptor(window, 'requestAnimationFrame');
    const originalCancelAnimationFrame = Object.getOwnPropertyDescriptor(window, 'cancelAnimationFrame');
    const visualViewport = Object.assign(new EventTarget(), {
      height: 468,
      width: 352,
      offsetTop: 12,
      offsetLeft: 4,
    }) as unknown as VisualViewport;
    const scrollIntoView = vi.fn();
    const pendingFrames = new Map<number, FrameRequestCallback>();
    let nextFrameId = 0;
    const requestAnimationFrame = vi.fn((callback: FrameRequestCallback) => {
      const frameId = ++nextFrameId;
      pendingFrames.set(frameId, callback);
      return frameId;
    });
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: visualViewport });
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: scrollIntoView });
    Object.defineProperty(window, 'requestAnimationFrame', { configurable: true, value: requestAnimationFrame });
    Object.defineProperty(window, 'cancelAnimationFrame', {
      configurable: true,
      value: (frameId: number) => pendingFrames.delete(frameId),
    });

    const { unmount } = render(<SwapSettingsDialog {...defaultSettingsProps} />);
    const input = screen.getByRole('textbox', { name: '自定义滑点' });
    let inputTop = 100;
    vi.spyOn(input, 'getBoundingClientRect').mockImplementation(() => ({
      bottom: inputTop + 20,
      height: 20,
      left: 20,
      right: 120,
      top: inputTop,
      width: 100,
      x: 20,
      y: inputTop,
      toJSON: () => ({}),
    }));
    input.focus();
    visualViewport.dispatchEvent(new Event('resize'));
    visualViewport.dispatchEvent(new Event('scroll'));
    expect(requestAnimationFrame).toHaveBeenCalledTimes(2);
    act(() => {
      const callbacks = [...pendingFrames.values()];
      pendingFrames.clear();
      callbacks.forEach((callback) => callback(16));
    });
    expect(scrollIntoView).not.toHaveBeenCalled();

    inputTop = 450;
    visualViewport.dispatchEvent(new Event('resize'));
    visualViewport.dispatchEvent(new Event('scroll'));
    expect(requestAnimationFrame).toHaveBeenCalledTimes(4);
    act(() => {
      const callbacks = [...pendingFrames.values()];
      pendingFrames.clear();
      callbacks.forEach((callback) => callback(32));
    });

    const backdrop = screen.getByRole('dialog', { name: '设置' });
    expect(backdrop.style.getPropertyValue('--dialog-viewport-height')).toBe('468px');
    expect(backdrop.style.getPropertyValue('--dialog-viewport-width')).toBe('352px');
    expect(backdrop.style.getPropertyValue('--dialog-viewport-top')).toBe('12px');
    expect(backdrop.style.getPropertyValue('--dialog-viewport-left')).toBe('4px');
    expect(scrollIntoView).toHaveBeenLastCalledWith({ block: 'center', inline: 'nearest' });

    unmount();
    if (originalVisualViewport) Object.defineProperty(window, 'visualViewport', originalVisualViewport);
    else Reflect.deleteProperty(window, 'visualViewport');
    if (originalScrollIntoView) {
      Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', originalScrollIntoView);
    } else {
      Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
    }
    if (originalRequestAnimationFrame) {
      Object.defineProperty(window, 'requestAnimationFrame', originalRequestAnimationFrame);
    } else {
      Reflect.deleteProperty(window, 'requestAnimationFrame');
    }
    if (originalCancelAnimationFrame) {
      Object.defineProperty(window, 'cancelAnimationFrame', originalCancelAnimationFrame);
    } else {
      Reflect.deleteProperty(window, 'cancelAnimationFrame');
    }
  });

  it('keeps auto selected and explains temporary manual slippage while tax is unavailable', () => {
    const onAutoSlippageChange = vi.fn();
    const onSlippage = vi.fn();

    render(
      <SwapSettingsDialog
        {...defaultSettingsProps}
        autoSlippageEnabled
        autoSlippageActive={false}
        slippageBps={100}
        onAutoSlippageChange={onAutoSlippageChange}
        onSlippage={onSlippage}
      />,
    );

    expect(screen.getByRole('button', { name: '自动' }).className).toContain('active');
    expect(screen.getByText('测税暂不可用，当前临时使用手动滑点。')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '0.5%' }));
    expect(onAutoSlippageChange).toHaveBeenLastCalledWith(false);
    expect(onSlippage).toHaveBeenLastCalledWith(50);
  });

  it('does not show the suspension hint when auto slippage is active or unspecified', () => {
    const { rerender } = render(
      <SwapSettingsDialog
        {...defaultSettingsProps}
        autoSlippageEnabled
        autoSlippageActive
        onAutoSlippageChange={vi.fn()}
      />,
    );

    expect(screen.queryByText('测税暂不可用，当前临时使用手动滑点。')).toBeNull();

    rerender(
      <SwapSettingsDialog
        {...defaultSettingsProps}
        autoSlippageEnabled
        onAutoSlippageChange={vi.fn()}
      />,
    );
    expect(screen.queryByText('测税暂不可用，当前临时使用手动滑点。')).toBeNull();
  });

  it('updates slippage from preset and keeps custom percent editing stable', () => {
    const onSlippage = vi.fn();
    function Host() {
      const [slippageBps, setSlippageBps] = useState(120);
      return (
        <SwapSettingsDialog
          {...defaultSettingsProps}
          themeMode="light"
          slippageBps={slippageBps}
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
        {...defaultSettingsProps}
        themeMode="light"
        onThemeChange={onThemeChange}
      />,
    );

    expect(screen.queryByText('跟随系统')).toBeNull();
    const darkModeSwitch = screen.getByRole('switch', { name: '深色模式' });
    expect(darkModeSwitch.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(darkModeSwitch);
    expect(onThemeChange).toHaveBeenCalledWith('dark');
  });

  it('shows gas speed and slippage above dark mode and updates selection', () => {
    const onGasSpeedChange = vi.fn();
    const { container } = render(
      <SwapSettingsDialog
        {...defaultSettingsProps}
        gasOptions={getGasSpeedOptions(56)}
        selectedGasSpeed="fast"
        onGasSpeedChange={onGasSpeedChange}
      />,
    );

    const gasGroup = screen.getByRole('group', { name: '默认交易速度（GWEI）' });
    const slippageGroup = screen.getByRole('group', { name: '滑点上限' });
    const darkModeSwitch = screen.getByRole('switch', { name: '深色模式' });
    expect(container.compareDocumentPosition(gasGroup) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(gasGroup.compareDocumentPosition(slippageGroup) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(slippageGroup.compareDocumentPosition(darkModeSwitch) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole('button', { name: '默认' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '默认' }).getAttribute('aria-pressed')).toBe('false');
    const fastOption = screen.getByRole('button', { name: '快速 (1)' });
    expect(fastOption.className).toContain('active');
    expect(fastOption.getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(fastOption);

    expect(onGasSpeedChange).toHaveBeenCalledWith('fast');
  });

  it('shows the three Robinhood fixed gas speed labels', () => {
    render(
      <SwapSettingsDialog
        {...defaultSettingsProps}
        gasOptions={[
          { key: 'default', labelKey: 'Default', label: 'Default' },
          {
            key: 'standard',
            labelKey: 'Medium speed',
            label: 'Medium speed (0.05)',
            gasPriceWei: '50000000',
            valueGwei: '0.05',
          },
          {
            key: 'fast',
            labelKey: 'Fast speed',
            label: 'Fast speed (0.1)',
            gasPriceWei: '100000000',
            valueGwei: '0.1',
          },
          {
            key: 'instant',
            labelKey: 'Instant',
            label: 'Instant (0.3)',
            gasPriceWei: '300000000',
            valueGwei: '0.3',
          },
        ]}
      />,
    );

    expect(screen.getByRole('button', { name: '中 (0.05)' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '快 (0.1)' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '即时 (0.3)' })).toBeTruthy();
  });

  it('shows gas speed help popover while the question icon is hovered', async () => {
    render(
      <SwapSettingsDialog
        {...defaultSettingsProps}
      />,
    );

    expect(screen.queryByRole('tooltip')).toBeNull();

    const helpButton = screen.getByRole('button', { name: '默认交易速度说明' });
    expect(helpButton.querySelector('.help-circle-icon')).toBeTruthy();
    fireEvent.mouseEnter(helpButton);

    expect((await screen.findByRole('tooltip')).textContent).toContain('GWEI 越高 = 速度越快 = 费用越高');

    fireEvent.mouseLeave(helpButton);

    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('explains the max slippage setting with a tooltip', async () => {
    render(<SwapSettingsDialog {...defaultSettingsProps} />);

    const helpButton = screen.getByRole('button', { name: '滑点上限说明' });
    expect(helpButton.querySelector('.help-circle-icon')).toBeTruthy();
    fireEvent.focus(helpButton);

    const tooltip = await screen.findByRole('tooltip');
    expect(tooltip.textContent).toContain('设置较高的滑点容差可以帮助交易成功');
    expect(tooltip.textContent).toContain('但您可能无法获得如此优惠的价格。');
  });

  it('shows and disables a fixed gas option below the network requirement', () => {
    const onGasSpeedChange = vi.fn();
    render(
      <SwapSettingsDialog
        {...defaultSettingsProps}
        gasOptions={[
          { key: 'default', labelKey: 'Default', label: 'Default', gasPriceWei: '400000000' },
          {
            key: 'standard',
            labelKey: 'Standard',
            label: 'Standard (0.2)',
            gasPriceWei: '200000000',
            valueGwei: '0.2',
            disabled: true,
            unavailableReason: 'below-minimum',
          },
        ]}
        selectedGasSpeed="standard"
        onGasSpeedChange={onGasSpeedChange}
      />,
    );

    const unavailable = screen.getByRole('button', { name: '标准 (0.2) · 暂不可用' });
    expect((unavailable as HTMLButtonElement).disabled).toBe(true);
    expect(unavailable.getAttribute('title')).toBe('当前设置的 Gas 价格低于网络要求。');
    fireEvent.click(unavailable);
    expect(onGasSpeedChange).not.toHaveBeenCalled();
  });

  it('shows gas saving switch and explains it with tooltip', async () => {
    const onGasSavingChange = vi.fn();
    const { container } = render(
      <SwapSettingsDialog
        {...defaultSettingsProps}
        onGasSavingChange={onGasSavingChange}
      />,
    );

    const gasSavingSwitch = screen.getByRole('switch', { name: '节省 Gas' });
    expect(container.compareDocumentPosition(gasSavingSwitch) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(gasSavingSwitch.getAttribute('aria-checked')).toBe('false');

    fireEvent.click(gasSavingSwitch);
    expect(onGasSavingChange).toHaveBeenCalledWith(true);

    const helpButton = screen.getByRole('button', { name: '节省 Gas说明' });
    expect(helpButton.querySelector('.help-circle-icon')).toBeTruthy();

    fireEvent.mouseEnter(helpButton);

    const tooltip = await screen.findByRole('tooltip');
    expect(tooltip.textContent).toContain('基于EIP-7702标准，将授权和交易合并成一个交易请求。');
    expect(tooltip.textContent).toContain('无需支付多次gas，只需支付一次，节省gas。');
  });

  it('explains that unlimited approval can be reused across operations', async () => {
    render(
      <SwapSettingsDialog
        {...defaultSettingsProps}
        preciseApprovalEnabled
        onPreciseApprovalChange={vi.fn()}
      />,
    );

    fireEvent.mouseEnter(screen.getByRole('button', { name: '精准授权说明' }));

    const tooltip = await screen.findByRole('tooltip');
    expect(tooltip.textContent).toContain('关闭：需要授权时直接授予无限额度，后续操作可重复使用。');
  });

  it('ignores removed execution-mode props from legacy callers', () => {
    const removedLabel = ['极速', '模式'].join('');
    const enabledProp = ['fast', 'Swap', 'Enabled'].join('');
    const changeProp = ['on', 'Fast', 'Swap', 'Change'].join('');
    const legacyProps = {
      [enabledProp]: true,
      [changeProp]: vi.fn(),
    };

    render(<SwapSettingsDialog {...defaultSettingsProps} {...legacyProps} />);

    expect(screen.queryByRole('switch', { name: removedLabel })).toBeNull();
  });

  it('disables the whole gas saving setting when batch is unsupported', () => {
    render(
      <SwapSettingsDialog
        {...defaultSettingsProps}
        gasSavingEnabled
        gasSavingDisabled
        gasSavingUnsupported
      />,
    );

    const gasSavingSwitch = screen.getByRole('switch', { name: '节省 Gas' });
    expect((gasSavingSwitch as HTMLButtonElement).disabled).toBe(true);
    expect(gasSavingSwitch.getAttribute('aria-checked')).toBe('false');
    expect(screen.getByText('当前钱包环境不支持')).toBeTruthy();
  });
});
