import { fireEvent, render } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import { SwapTradeDetailsView } from '../../src/shared/components/swap';

describe('SwapTradeDetailsView', () => {
  it('renders chain-neutral trade details and forwards actions', () => {
    const onSwitchPrice = vi.fn();
    const onEditSlippage = vi.fn();
    const onOpenDetails = vi.fn();
    const { container, getByRole } = render(
      <SwapTradeDetailsView
        priceText="1 SOL = 140 USDT"
        slippageText="1%"
        slippageAuto
        expanded
        taxRows={<div class="detail-row">Token2022 fee</div>}
        progress={{ label: '进度', text: '42%', percent: 42 }}
        rows={[{ id: 'min-received', label: '最小接收数量', value: '139 USDT' }]}
        route={{
          label: '兑换路径',
          content: <span>SOL -&gt; USDT</span>,
          onOpenDetails,
        }}
        onSwitchPrice={onSwitchPrice}
        onEditSlippage={onEditSlippage}
      />,
    );

    expect(container.textContent).toContain('1 SOL = 140 USDT');
    expect(container.textContent).toContain('1%（自动）');
    expect(container.textContent).toContain('Token2022 fee');
    expect(container.textContent).toContain('42%');
    expect(container.textContent).toContain('最小接收数量139 USDT');
    expect(container.textContent).toContain('兑换路径SOL -> USDT');
    expect(container.querySelector('.internal-progress-track span')?.getAttribute('style')).toContain('width: 42%');
    expect(container.querySelector('.detail-route-row')).toBeTruthy();
    expect(container.querySelector('.route-path-viewport')?.getAttribute('role')).toBe('region');
    expect(container.querySelector('.route-path-viewport')?.getAttribute('aria-label')).toBe('兑换路径');
    expect(container.querySelector('.route-path-viewport')?.contains(container.querySelector('.route-details-button'))).toBe(false);

    fireEvent.click(getByRole('button', { name: '切换价格代币' }));
    fireEvent.click(getByRole('button', { name: '编辑滑点上限' }));
    fireEvent.click(getByRole('button', { name: '详情' }));

    expect(onSwitchPrice).toHaveBeenCalledTimes(1);
    expect(onEditSlippage).toHaveBeenCalledTimes(1);
    expect(onOpenDetails).toHaveBeenCalledTimes(1);
  });

  it('can omit slippage for swap modes where slippage does not apply', () => {
    const { container } = render(
      <SwapTradeDetailsView priceText="1 WBNB = 1 BNB" slippageText="5%" showSlippage={false} />,
    );

    expect(container.textContent).toContain('1 WBNB = 1 BNB');
    expect(container.textContent).not.toContain('滑点');
    expect(container.textContent).not.toContain('5%');
  });

  it('keeps the default automatic label while loading and only shows failure after loading ends', () => {
    const rendered = render(
      <SwapTradeDetailsView
        priceText="1 BNB = 700 USDT"
        slippageText="1%"
        slippageAuto
        slippageAutoLoading
      />,
    );

    expect(rendered.container.textContent).toContain('1%（自动）');
    expect(rendered.container.querySelector('.detail-auto-mode.danger')).toBeNull();
    expect(rendered.getByRole('status', { name: '加载中' })).toBeTruthy();

    rendered.rerender(
      <SwapTradeDetailsView
        priceText="1 BNB = 700 USDT"
        slippageText="1%"
        slippageAutoFailed
      />,
    );

    expect(rendered.container.textContent).toContain('1%（自动失败）');
    expect(rendered.container.querySelector('.detail-auto-mode:not(.danger)')).toBeNull();
    expect(rendered.queryByRole('status', { name: '加载中' })).toBeNull();
  });
});
