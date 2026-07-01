import { fireEvent, render, screen } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import { V3SimpleRangeSelector } from '../../src/ecosystems/evm/features/liquidity/components/V3SimpleRangeSelector';

function defaultProps() {
  return {
    mode: 'recommended' as const,
    recommendedRangePercent: 50,
    currentPriceText: '1,000',
    rangeLabel: '价格区间（1 BNB = ? USDT）',
    priceLowerInput: '500',
    priceUpperInput: '1500',
    tickLowerInput: '-100',
    tickUpperInput: '100',
    customRangePercentInput: '',
    onMode: vi.fn(),
    onCustomRangePercentInput: vi.fn(),
    onInitialPriceInput: vi.fn(),
    onInitialPriceDirectionToggle: vi.fn(),
    onUseMarketInitialPrice: vi.fn(),
    onPriceLowerInput: vi.fn(),
    onPriceUpperInput: vi.fn(),
    onTickLowerInput: vi.fn(),
    onTickUpperInput: vi.fn(),
  };
}

describe('V3SimpleRangeSelector', () => {
  it('shows simple range choices and hides advanced inputs by default', () => {
    render(<V3SimpleRangeSelector {...defaultProps()} />);

    expect(screen.getByRole('button', { name: '10%' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '20%' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '50%' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '全区间' })).toBeTruthy();
    expect(screen.getByLabelText('自定义百分比')).toBeTruthy();
    expect(screen.getByRole('button', { name: '手动设置' })).toBeTruthy();
    expect(screen.getByText('当前价格')).toBeTruthy();
    expect(screen.getByText('1,000')).toBeTruthy();
    expect(screen.getByText('价格区间')).toBeTruthy();
    expect(screen.queryByText('价格区间（1 BNB = ? USDT）')).toBeNull();
    expect(document.body.textContent).not.toContain('适合大多数新手');
    expect(screen.queryByLabelText('最低价格')).toBeNull();
    expect(screen.queryByText('协议价格刻度')).toBeNull();
  });

  it('calls back when the user changes range mode', () => {
    const props = defaultProps();
    render(<V3SimpleRangeSelector {...props} />);

    fireEvent.click(screen.getByRole('button', { name: '20%' }));
    expect(props.onMode).toHaveBeenCalledWith('recommended', 20);
    fireEvent.input(screen.getByLabelText('自定义百分比'), { target: { value: '35' } });
    expect(props.onCustomRangePercentInput).toHaveBeenCalledWith('35');
    fireEvent.click(screen.getByRole('button', { name: '全区间' }));
    expect(props.onMode).toHaveBeenCalledWith('full');
    fireEvent.click(screen.getByRole('button', { name: '手动设置' }));
    expect(props.onMode).toHaveBeenCalledWith('manual');
  });

  it('keeps missing pool initial price inside the range selector heading area', () => {
    const props = {
      ...defaultProps(),
      initialPriceLabel: '初始价格（1 USDT = ? BNB）',
      initialPriceNotice: '该 V3 池还未创建。',
      initialPriceInput: '',
      canUseMarketInitialPrice: true,
    };
    render(<V3SimpleRangeSelector {...props} />);

    expect(screen.getByText('该 V3 池还未创建。')).toBeTruthy();
    expect(screen.getAllByText('初始价格')).toHaveLength(1);
    expect(screen.queryByText('设置价格范围')).toBeNull();
    expect(screen.queryByText(/请先设置初始兑换比例/)).toBeNull();
    fireEvent.input(screen.getByLabelText('初始价格（1 USDT = ? BNB）'), { target: { value: '0.0016666667' } });
    expect(props.onInitialPriceInput).toHaveBeenCalledWith('0.0016666667');
    fireEvent.click(screen.getByRole('button', { name: '使用市价' }));
    expect(props.onUseMarketInitialPrice).toHaveBeenCalledTimes(1);
  });

  it('renders the initial price as a two-line ratio input', () => {
    const props = {
      ...defaultProps(),
      currentPriceLabel: '初始价格',
      initialPriceBaseSymbol: 'USDT',
      initialPriceQuoteSymbol: 'BNB',
      initialPriceLabel: '初始价格（1 USDT = ? BNB）',
      initialPriceInput: '0.0016666667',
      canUseMarketInitialPrice: true,
    };
    render(<V3SimpleRangeSelector {...props} />);

    expect(screen.getAllByText('初始价格')).toHaveLength(1);
    expect(screen.getByText('1 USDT =')).toBeTruthy();
    expect(screen.getByText('BNB')).toBeTruthy();
    const directionButton = screen.getByRole('button', { name: '切换汇率分母' });
    expect(directionButton.closest('.v3-simple-section-title')).toBeTruthy();
    expect(directionButton.closest('.v3-simple-initial-price-title-row')).toBeNull();
    fireEvent.click(directionButton);
    expect(props.onInitialPriceDirectionToggle).toHaveBeenCalledTimes(1);
    expect((screen.getByLabelText('初始价格（1 USDT = ? BNB）') as HTMLInputElement).value).toBe('0.0016666667');
  });

  it('disables every range entry when the current or initial price is missing', () => {
    const props = {
      ...defaultProps(),
      mode: 'full' as const,
      recommendedDisabled: true,
      rangeControlsDisabled: true,
    };
    render(<V3SimpleRangeSelector {...props} />);

    for (const name of ['10%', '20%', '50%', '全区间', '手动设置']) {
      expect((screen.getByRole('button', { name }) as HTMLButtonElement).disabled).toBe(true);
    }
    expect((screen.getByLabelText('自定义百分比') as HTMLInputElement).disabled).toBe(true);
  });

  it('shows manual price and tick controls only in manual mode', () => {
    const props = { ...defaultProps(), mode: 'manual' as const };
    render(<V3SimpleRangeSelector {...props} />);

    fireEvent.input(screen.getByLabelText('最低价格'), { target: { value: '800' } });
    fireEvent.input(screen.getByLabelText('最高价格'), { target: { value: '1200' } });

    expect(props.onPriceLowerInput).toHaveBeenCalledWith('800');
    expect(props.onPriceUpperInput).toHaveBeenCalledWith('1200');
    expect(screen.getByText('协议价格刻度')).toBeTruthy();
  });
});
