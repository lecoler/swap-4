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

  it('shows the simplified V3 range selector without advanced fields by default', () => {
    const props = {
      ...defaultProps(),
      tokenA: bnb,
      tokenB: usdt,
      dexType: 'pancake-v3' as const,
      canBuildClRangeAction: true,
      canBuildV3Action: true,
      v3RangeCurrentPrice: 100,
      priceLowerInput: '80',
      priceUpperInput: '120',
      tickLowerInput: '-120',
      tickUpperInput: '120',
      onV3RangeMode: vi.fn(),
    };

    render(<AddLiquidityPanel {...props} />);

    expect(screen.getByText('设置价格范围')).toBeTruthy();
    expect(screen.getByRole('button', { name: '系统推荐' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '全区间' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '手动设置' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '系统推荐' }));
    expect(props.onV3RangeMode).toHaveBeenCalledWith('recommended');
    expect(screen.queryByText('高级：单独编辑代币数量')).toBeNull();
    expect(screen.getAllByLabelText('BNB').some((element) => element.tagName === 'INPUT')).toBe(true);
    expect(screen.getAllByLabelText('USDT').some((element) => element.tagName === 'INPUT')).toBe(true);
    expect(screen.queryByText('最低 Tick')).toBeNull();
    expect(screen.queryByText('最高 Tick')).toBeNull();
    expect(screen.queryByText('协议价格刻度')).toBeNull();
  });

  it('shows a market price action for pool initialization', () => {
    const props = {
      ...defaultProps(),
      tokenA: bnb,
      tokenB: usdt,
      dexType: 'pancake-v3' as const,
      canBuildClRangeAction: true,
      canBuildV3Action: true,
      initialPriceTokens: { token0: usdt, token1: bnb },
      initialPriceInput: '',
      canUseMarketInitialPrice: true,
      onUseMarketInitialPrice: vi.fn(),
    };

    render(<AddLiquidityPanel {...props} />);

    const marketButton = screen.getByRole('button', { name: '使用市价' });
    expect(marketButton.classList.contains('mini')).toBe(true);
    fireEvent.click(marketButton);
    expect(props.onUseMarketInitialPrice).toHaveBeenCalledTimes(1);
  });

  it('formats tiny V3 current prices without scientific notation', () => {
    render(
      <AddLiquidityPanel
        {...defaultProps()}
        tokenA={bnb}
        tokenB={usdt}
        dexType="pancake-v3"
        canBuildClRangeAction
        canBuildV3Action
        v3RangeCurrentPrice={2.7266783e-13}
      />,
    );

    expect(screen.getByText('0.00000000000027266783')).toBeTruthy();
    expect(document.body.textContent).not.toContain('e-');
  });

  it('explains missing V3 pool initialization as an initial ratio', () => {
    render(
      <AddLiquidityPanel
        {...defaultProps()}
        tokenA={bnb}
        tokenB={usdt}
        dexType="pancake-v3"
        canBuildClRangeAction
        canBuildV3Action
        initialPriceTokens={{ token0: usdt, token1: bnb }}
        initialPriceInput="0.0016666667"
        canUseMarketInitialPrice
      />,
    );

    expect(screen.getByText('这是一个新池子，需要设置初始兑换比例。')).toBeTruthy();
    expect(screen.getByLabelText(/起始兑换比例/)).toBeTruthy();
    expect(screen.getByRole('button', { name: '已使用当前市场价' })).toBeTruthy();
  });

  it('shows a V3 total budget input for auto amount splitting', () => {
    const props = {
      ...defaultProps(),
      tokenA: bnb,
      tokenB: usdt,
      dexType: 'pancake-v3' as const,
      canBuildClRangeAction: true,
      canBuildV3Action: true,
      v3RangeCurrentPrice: 100,
      priceLowerInput: '80',
      priceUpperInput: '120',
      tickLowerInput: '-120',
      tickUpperInput: '120',
      autoBudgetInput: '',
      canUseAutoBudget: true,
      onAutoBudgetInput: vi.fn(),
    };

    render(<AddLiquidityPanel {...props} />);

    expect(screen.getByText(/预计使用/)).toBeTruthy();
    fireEvent.input(screen.getByLabelText('总投入金额（USD）'), { target: { value: '100' } });
    expect(props.onAutoBudgetInput).toHaveBeenCalledWith('100');
  });

  it('renders V3 simple mode with total budget as the primary input', () => {
    const props = {
      ...defaultProps(),
      tokenA: bnb,
      tokenB: usdt,
      dexType: 'pancake-v3' as const,
      canBuildClRangeAction: true,
      canBuildV3Action: true,
      v3RangeMode: 'recommended' as const,
      v3RecommendedRangePercent: 50,
      v3RangeCurrentPrice: 100,
      priceRangeLabel: '价格区间（1 BNB = ? USDT）',
      amountA: '0.1',
      amountB: '60',
      autoBudgetInput: '120',
      canUseAutoBudget: true,
      onAutoBudgetInput: vi.fn(),
      onV3RangeMode: vi.fn(),
    };

    render(<AddLiquidityPanel {...props} />);

    expect(screen.getByText('设置价格范围')).toBeTruthy();
    fireEvent.input(screen.getByLabelText('总投入金额（USD）'), { target: { value: '200' } });
    expect(props.onAutoBudgetInput).toHaveBeenCalledWith('200');
    expect(screen.queryByText('高级：单独编辑代币数量')).toBeNull();
    expect(screen.getAllByLabelText('BNB').some((element) => element.tagName === 'INPUT')).toBe(true);
    expect(screen.getAllByLabelText('USDT').some((element) => element.tagName === 'INPUT')).toBe(true);
    const splitSummary = screen.getByText(/预计使用/).closest('.liquidity-split-summary');
    const submitButton = screen.getByRole('button', { name: '请输入金额' });
    expect(splitSummary).toBeTruthy();
    expect(Boolean(splitSummary!.compareDocumentPosition(submitButton) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
    expect(screen.queryByText('协议价格刻度')).toBeNull();
  });

  it('reveals manual V3 price controls only when manual range is selected', () => {
    const props = {
      ...defaultProps(),
      tokenA: bnb,
      tokenB: usdt,
      dexType: 'pancake-v3' as const,
      canBuildClRangeAction: true,
      canBuildV3Action: true,
      v3RangeMode: 'manual' as const,
      v3RecommendedRangePercent: 50,
      v3RangeCurrentPrice: 100,
      priceLowerInput: '80',
      priceUpperInput: '120',
      tickLowerInput: '-120',
      tickUpperInput: '120',
    };

    render(<AddLiquidityPanel {...props} />);

    expect(screen.getByLabelText('最低价格')).toBeTruthy();
    expect(screen.getByLabelText('最高价格')).toBeTruthy();
    expect(screen.getByText('协议价格刻度')).toBeTruthy();
  });
});
