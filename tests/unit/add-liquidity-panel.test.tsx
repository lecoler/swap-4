import { fireEvent, render, screen, within } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import { AddLiquidityPanel, type AddLiquidityPanelProps } from '../../src/ecosystems/evm/features/liquidity/components/AddLiquidityPanel';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';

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
    slippageText: '0.5%',
    buttonState: { disabled: true, label: '请输入金额' },
    onAmountA: vi.fn(),
    onAmountB: vi.fn(),
    onSelectTokenA: vi.fn(),
    onSelectTokenB: vi.fn(),
    onQuickTokenA: vi.fn(),
    onQuickTokenB: vi.fn(),
    onSubmit: vi.fn(),
    onEditSlippage: vi.fn(),
    onInitialPriceInput: vi.fn(),
    onPriceLowerInput: vi.fn(),
    onPriceUpperInput: vi.fn(),
    onTickLowerInput: vi.fn(),
    onTickUpperInput: vi.fn(),
  };
}

// Fixtures describe complete user scenarios; production receives the three UI boundaries separately.
function formProps(input: AddLiquidityPanelProps['deposit'] & NonNullable<AddLiquidityPanelProps['range']> & Omit<AddLiquidityPanelProps, 'deposit' | 'range'>): AddLiquidityPanelProps {
  const { tokenA, tokenB, amountA, tokenABalance, tokenABalanceAction, amountAUsd, tokenSelectionDisabled, onAmountA, onAmountAInputIssue, onSelectTokenA, onQuickTokenA, amountB, tokenBBalance, tokenBBalanceAction, amountBUsd, onAmountB, onAmountBInputIssue, onSelectTokenB, onQuickTokenB, canBuildClRangeAction, initialPriceTokens, initialPriceInput, onInitialPriceInput, canUseMarketInitialPrice, onUseMarketInitialPrice, canBuildV3Action, v3AddMode, onV3AddMode, selectedPositionId, v3PositionIds, onSelectedPositionId, v3IncreasePositionSummary, v3RangeMode, v3RecommendedRangePercent, v3RecommendedRangePercents, v3CustomRangePercentInput, v3RecommendedDisabled, v3RangeCurrentPrice, v3RangeCurrentPriceLabel, priceRangeLabel, initialPriceInverted, v3RangeControlsDisabled, v3RangeError, v3ManualRangeSource, priceLowerInput, priceUpperInput, tickLowerInput, tickUpperInput, onV3RangeMode, onV3CustomRangePercentInput, onInitialPriceDirectionToggle, onPriceLowerInput, onPriceUpperInput, onTickLowerInput, onTickUpperInput, autoBudgetInput, onAutoBudgetInput, canUseAutoBudget, ...general } = input;
  return { ...general, deposit: { tokenA, tokenB, amountA, tokenABalance, tokenABalanceAction, amountAUsd, tokenSelectionDisabled, onAmountA, onAmountAInputIssue, onSelectTokenA, onQuickTokenA, amountB, tokenBBalance, tokenBBalanceAction, amountBUsd, onAmountB, onAmountBInputIssue, onSelectTokenB, onQuickTokenB }, range: canBuildClRangeAction ? { canBuildClRangeAction, initialPriceTokens, initialPriceInput, onInitialPriceInput, canUseMarketInitialPrice, onUseMarketInitialPrice, canBuildV3Action, v3AddMode, onV3AddMode, selectedPositionId, v3PositionIds, onSelectedPositionId, v3IncreasePositionSummary, v3RangeMode, v3RecommendedRangePercent, v3RecommendedRangePercents, v3CustomRangePercentInput, v3RecommendedDisabled, v3RangeCurrentPrice, v3RangeCurrentPriceLabel, priceRangeLabel, initialPriceInverted, v3RangeControlsDisabled, v3RangeError, v3ManualRangeSource, priceLowerInput, priceUpperInput, tickLowerInput, tickUpperInput, onV3RangeMode, onV3CustomRangePercentInput, onInitialPriceDirectionToggle, onPriceLowerInput, onPriceUpperInput, onTickLowerInput, onTickUpperInput, autoBudgetInput, onAutoBudgetInput, canUseAutoBudget } : undefined };
}

describe('AddLiquidityPanel', () => {
  it('shows the missing input state when no pair is selected', () => {
    render(<AddLiquidityPanel {...formProps({ ...defaultProps() })} />);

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

    render(<AddLiquidityPanel {...formProps({ ...props })} />);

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
      onV3CustomRangePercentInput: vi.fn(),
    };

    render(<AddLiquidityPanel {...formProps({ ...props })} />);

    expect(screen.getByText('设置价格范围')).toBeTruthy();
    const rangeGroup = within(screen.getByRole('group', { name: '设置价格范围' }));
    expect(rangeGroup.getByRole('button', { name: '10%' })).toBeTruthy();
    expect(rangeGroup.getByRole('button', { name: '20%' })).toBeTruthy();
    expect(rangeGroup.getByRole('button', { name: '50%' })).toBeTruthy();
    expect(rangeGroup.getByRole('button', { name: '全区间' })).toBeTruthy();
    expect(rangeGroup.getByLabelText('自定义百分比')).toBeTruthy();
    expect(rangeGroup.getByRole('button', { name: '手动设置' })).toBeTruthy();

    fireEvent.click(rangeGroup.getByRole('button', { name: '20%' }));
    expect(props.onV3RangeMode).toHaveBeenCalledWith('recommended', 20);
    fireEvent.input(rangeGroup.getByLabelText('自定义百分比'), { target: { value: '35' } });
    expect(props.onV3CustomRangePercentInput).toHaveBeenCalledWith('35');
    expect(screen.queryByText('高级：单独编辑代币数量')).toBeNull();
    expect(screen.getAllByLabelText('BNB').some((element) => element.tagName === 'INPUT')).toBe(true);
    expect(screen.getAllByLabelText('USDT').some((element) => element.tagName === 'INPUT')).toBe(true);
    expect(screen.queryByText('最低 Tick')).toBeNull();
    expect(screen.queryByText('最高 Tick')).toBeNull();
    expect(screen.queryByText('协议价格刻度')).toBeNull();
  });

  it('renders a V3 add mode switch when existing positions are available', () => {
    const onMode = vi.fn();
    render(
      <AddLiquidityPanel {...formProps({ ...defaultProps(), tokenA: bnb, tokenB: usdt, dexType: "pancake-v3", canBuildClRangeAction: true, canBuildV3Action: true, v3AddMode: "mint", v3PositionIds: ['123'], selectedPositionId: "123", onV3AddMode: onMode })} />,
    );

    fireEvent.click(screen.getByRole('button', { name: '追加已有仓位' }));

    expect(onMode).toHaveBeenCalledWith('increase');
  });

  it('locks the V3 range editor in increase mode and keeps amount inputs visible', () => {
    render(
      <AddLiquidityPanel {...formProps({ ...defaultProps(), tokenA: bnb, tokenB: usdt, dexType: "pancake-v3", canBuildClRangeAction: true, canBuildV3Action: true, v3AddMode: "increase", v3PositionIds: ['123'], selectedPositionId: "123", v3IncreasePositionSummary: { feeLabel: '0.25%', tickLower: -600, tickUpper: 600 }, tokenSelectionDisabled: true })} />,
    );

    expect(document.body.textContent).toContain('追加到仓位');
    expect(document.body.textContent).toContain('#123');
    expect(screen.queryByRole('group', { name: '设置价格范围' })).toBeNull();
    expect(screen.getAllByLabelText('BNB').some((element) => element.tagName === 'INPUT')).toBe(true);
    expect(screen.getAllByLabelText('USDT').some((element) => element.tagName === 'INPUT')).toBe(true);
    expect(screen.getAllByRole('button', { name: 'BNB' }).every((element) => (element as HTMLButtonElement).disabled)).toBe(true);
    expect(screen.getAllByRole('button', { name: 'USDT' }).every((element) => (element as HTMLButtonElement).disabled)).toBe(true);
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
      onInitialPriceDirectionToggle: vi.fn(),
    };

    render(<AddLiquidityPanel {...formProps({ ...props })} />);

    const marketButton = screen.getByRole('button', { name: '使用市价' });
    expect(marketButton.closest('.v3-simple-section-heading')).toBeTruthy();
    expect(marketButton.closest('.v3-simple-section-heading')?.textContent).toContain('初始价格');
    expect(document.body.textContent).not.toContain('设置价格范围');
    expect(document.querySelector('.liquidity-initial-price-field.simple-initial-ratio')).toBeNull();
    const directionButton = screen.getByRole('button', { name: '切换汇率分母' });
    expect(directionButton.closest('.v3-simple-section-title')).toBeTruthy();
    fireEvent.click(directionButton);
    expect(props.onInitialPriceDirectionToggle).toHaveBeenCalledTimes(1);
    fireEvent.click(marketButton);
    expect(props.onUseMarketInitialPrice).toHaveBeenCalledTimes(1);
  });

  it('formats tiny V3 current prices with the shared compact number style', () => {
    render(
      <AddLiquidityPanel {...formProps({ ...defaultProps(), tokenA: bnb, tokenB: usdt, dexType: "pancake-v3", canBuildClRangeAction: true, canBuildV3Action: true, v3RangeCurrentPrice: 2.7266783e-13 })} />,
    );

    expect(screen.getByText('0.0₁₂272667')).toBeTruthy();
    expect(document.body.textContent).not.toContain('e-');
  });

  it('explains missing V3 pool initialization as an initial ratio', () => {
    render(
      <AddLiquidityPanel {...formProps({ ...defaultProps(), tokenA: bnb, tokenB: usdt, dexType: "pancake-v3", canBuildClRangeAction: true, canBuildV3Action: true, initialPriceTokens: { token0: usdt, token1: bnb }, initialPriceInput: "0.0016666667", canUseMarketInitialPrice: true })} />,
    );

    expect(screen.getByText('该 V3 池还未创建。')).toBeTruthy();
    expect(screen.getByLabelText(/初始价格/)).toBeTruthy();
    expect(screen.getByRole('button', { name: '使用市价' })).toBeTruthy();
    expect(screen.getAllByText('初始价格')).toHaveLength(1);
    expect(screen.getByText('价格区间')).toBeTruthy();
    expect(document.body.textContent).not.toContain('请先设置初始兑换比例');
    expect(document.body.textContent).not.toContain('设置初始价格');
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

    render(<AddLiquidityPanel {...formProps({ ...props })} />);

    expect(screen.getByText(/预计使用/)).toBeTruthy();
    expect(screen.getByText('输入金额')).toBeTruthy();
    expect(screen.queryByText(/直接输入任一代币数量/)).toBeNull();
    const budgetInput = screen.getByLabelText('总投入金额');
    expect(screen.queryByLabelText('总投入金额（USD）')).toBeNull();
    expect(budgetInput.closest('.liquidity-budget-input-shell')?.classList.contains('empty')).toBe(true);
    expect(budgetInput.closest('.liquidity-total-budget-field')?.textContent).toContain('$');
    fireEvent.input(budgetInput, { target: { value: '100' } });
    expect(props.onAutoBudgetInput).toHaveBeenCalledWith('100');
  });

  it('hides the V3 total budget module when reliable USD prices are unavailable', () => {
    const props = {
      ...defaultProps(),
      tokenA: bnb,
      tokenB: usdt,
      dexType: 'pancake-v3' as const,
      canBuildClRangeAction: true,
      canBuildV3Action: true,
      v3RangeCurrentPrice: 100,
      autoBudgetInput: '',
      canUseAutoBudget: false,
      onAutoBudgetInput: vi.fn(),
    };

    render(<AddLiquidityPanel {...formProps({ ...props })} />);

    expect(screen.getByText('输入金额')).toBeTruthy();
    expect(screen.queryByLabelText('总投入金额')).toBeNull();
    expect(screen.queryByText('暂无可靠价格，无法自动拆分。')).toBeNull();
    expect(screen.getAllByLabelText('BNB').some((element) => element.tagName === 'INPUT')).toBe(true);
    expect(screen.getAllByLabelText('USDT').some((element) => element.tagName === 'INPUT')).toBe(true);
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

    render(<AddLiquidityPanel {...formProps({ ...props })} />);

    expect(screen.getByText('设置价格范围')).toBeTruthy();
    expect(screen.getByText('输入金额')).toBeTruthy();
    expect(screen.queryByText('价格区间（1 BNB = ? USDT）')).toBeNull();
    expect((screen.getByLabelText('总投入金额').closest('.liquidity-budget-input-shell') as HTMLElement).classList.contains('empty')).toBe(false);
    fireEvent.input(screen.getByLabelText('总投入金额'), { target: { value: '200' } });
    expect(props.onAutoBudgetInput).toHaveBeenCalledWith('200');
    expect(screen.queryByText('高级：单独编辑代币数量')).toBeNull();
    expect(screen.getAllByLabelText('BNB').some((element) => element.tagName === 'INPUT')).toBe(true);
    expect(screen.getAllByLabelText('USDT').some((element) => element.tagName === 'INPUT')).toBe(true);
    fireEvent.input(screen.getAllByLabelText('BNB').find((element) => element.tagName === 'INPUT')!, { target: { value: '0.2' } });
    expect(props.onAmountA).toHaveBeenCalledWith('0.2');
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

    render(<AddLiquidityPanel {...formProps({ ...props })} />);

    expect(screen.getByLabelText('最低价格')).toBeTruthy();
    expect(screen.getByLabelText('最高价格')).toBeTruthy();
    expect(screen.getByText('协议价格刻度')).toBeTruthy();
  });
});
