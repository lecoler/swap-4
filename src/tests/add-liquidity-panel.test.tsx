import { fireEvent, render, screen } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import { AddLiquidityPanel } from '../liquidity/components/AddLiquidityPanel';
import type { Token } from '../routefi/types';

const bnb: Token = {
  chainId: 56,
  address: '0x0000000000000000000000000000000000000000',
  symbol: 'BNB',
  decimals: 18,
};

const usdt: Token = {
  chainId: 56,
  address: '0x55d398326f99059ff775485246999027b3197955',
  symbol: 'USDT',
  decimals: 18,
};

function defaultProps() {
  return {
    amountA: '',
    amountB: '',
    buttonState: { disabled: true, label: '请输入金额' },
    onAmountA: vi.fn(),
    onAmountB: vi.fn(),
    onSelectTokenA: vi.fn(),
    onSelectTokenB: vi.fn(),
    onQuickTokenA: vi.fn(),
    onQuickTokenB: vi.fn(),
    onSubmit: vi.fn(),
    onInitialPriceInput: vi.fn(),
    onPriceLowerInput: vi.fn(),
    onPriceUpperInput: vi.fn(),
    onTickLowerInput: vi.fn(),
    onTickUpperInput: vi.fn(),
    onBinCountXInput: vi.fn(),
    onBinCountYInput: vi.fn(),
    onBinInitialActiveIdInput: vi.fn(),
    onBinIdSlippageInput: vi.fn(),
  };
}

describe('AddLiquidityPanel', () => {
  it('shows the missing input state when no pair is selected', () => {
    render(<AddLiquidityPanel {...defaultProps()} />);

    expect(screen.getByText('请先选择 DEX 类型和两个代币。')).toBeTruthy();
    expect((screen.getByRole('button', { name: '请输入金额' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('renders token amount boxes and submits with a selected pair', () => {
    const props = {
      ...defaultProps(),
      tokenA: bnb,
      tokenB: usdt,
      dexType: 'pancake-v2' as const,
      amountA: '1',
      amountB: '600',
      v2InitialPriceAtoB: '600',
      v2InitialPriceBtoA: '0.001667',
      buttonState: { disabled: false, label: '添加流动性' },
      onSubmit: vi.fn(),
    };

    render(<AddLiquidityPanel {...props} />);

    expect(screen.getAllByLabelText('BNB').length).toBeGreaterThan(0);
    expect(screen.getAllByLabelText('USDT').length).toBeGreaterThan(0);
    expect(screen.getByText('600 USDT')).toBeTruthy();
    expect(screen.getByText('0.001667 BNB')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '添加流动性' }));
    expect(props.onSubmit).toHaveBeenCalledTimes(1);
  });
});
