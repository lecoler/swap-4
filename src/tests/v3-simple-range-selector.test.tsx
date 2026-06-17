import { fireEvent, render, screen } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import { V3SimpleRangeSelector } from '../liquidity/components/V3SimpleRangeSelector';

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
    onMode: vi.fn(),
    onPriceLowerInput: vi.fn(),
    onPriceUpperInput: vi.fn(),
    onTickLowerInput: vi.fn(),
    onTickUpperInput: vi.fn(),
  };
}

describe('V3SimpleRangeSelector', () => {
  it('shows simple range choices and hides advanced inputs by default', () => {
    render(<V3SimpleRangeSelector {...defaultProps()} />);

    expect(screen.getByRole('button', { name: '系统推荐' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '全区间' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '手动设置' })).toBeTruthy();
    expect(screen.getByText('当前价格')).toBeTruthy();
    expect(screen.getByText('1,000')).toBeTruthy();
    expect(screen.queryByLabelText('最低价格')).toBeNull();
    expect(screen.queryByText('协议价格刻度')).toBeNull();
  });

  it('calls back when the user changes range mode', () => {
    const props = defaultProps();
    render(<V3SimpleRangeSelector {...props} />);

    fireEvent.click(screen.getByRole('button', { name: '全区间' }));
    expect(props.onMode).toHaveBeenCalledWith('full');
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
