import type { Token } from '../../../domains/routefi/types';
import type { V3SortedTokens } from '../math/v3-price';
import type { LiquidityTokenSide } from './use-liquidity-form-state';
import { formatAutoAmountInput } from './liquidity-input-format';

interface V3AmountActionInput {
  setV3AutoBudgetInput: (value: string) => void;
  v3AmountCalculationRequest: { current: number };
  canUseV3AutoBudget: boolean;
  v3SortedTokens?: V3SortedTokens;
  v3RangeCurrentTick?: number;
  effectiveV3TickLower?: number;
  effectiveV3TickUpper?: number;
  tokenA?: Token;
  tokenB?: Token;
  v3Token0PriceUsd?: number;
  v3Token1PriceUsd?: number;
  setLiquidityEditedSide: (side: LiquidityTokenSide | undefined) => void;
  setAmountA: (value: string) => void;
  setAmountB: (value: string) => void;
}

export function createV3AmountActions(input: V3AmountActionInput) {
  const {
    setV3AutoBudgetInput,
    v3AmountCalculationRequest,
    canUseV3AutoBudget,
    v3SortedTokens,
    v3RangeCurrentTick,
    effectiveV3TickLower,
    effectiveV3TickUpper,
    tokenA,
    tokenB,
    v3Token0PriceUsd,
    v3Token1PriceUsd,
    setLiquidityEditedSide,
    setAmountA,
    setAmountB,
  } = input;
  const applyV3AutoBudget = async (value: string) => {
    setV3AutoBudgetInput(value);
    const requestId = v3AmountCalculationRequest.current + 1;
    v3AmountCalculationRequest.current = requestId;
    if (!canUseV3AutoBudget || !v3SortedTokens || v3RangeCurrentTick === undefined) return;
    const tickLower = effectiveV3TickLower;
    const tickUpper = effectiveV3TickUpper;
    if (tickLower === undefined || tickUpper === undefined || !tokenA || !tokenB) return;
    const { calculateV3AutoAmounts } = await import('../math/v3-auto-amounts');
    if (requestId !== v3AmountCalculationRequest.current) return;
    const result = calculateV3AutoAmounts({
      source: 'budget',
      value,
      tickCurrent: v3RangeCurrentTick,
      tickLower,
      tickUpper,
      token0PriceUsd: v3Token0PriceUsd,
      token1PriceUsd: v3Token1PriceUsd,
      token0Decimals: v3SortedTokens.token0.decimals,
      token1Decimals: v3SortedTokens.token1.decimals,
    });
    if (!result) return;
    const tokenAIsToken0 = v3SortedTokens.token0.address.toLowerCase() === tokenA.address.toLowerCase();
    const nextAmountA = tokenAIsToken0 ? result.amount0 : result.amount1;
    const nextAmountB = tokenAIsToken0 ? result.amount1 : result.amount0;
    // 总预算模式主动接管两个代币数量，避免 V2 单边联动逻辑继续覆盖输入。
    setLiquidityEditedSide(undefined);
    setAmountA(formatAutoAmountInput(nextAmountA, tokenA.decimals));
    setAmountB(formatAutoAmountInput(nextAmountB, tokenB.decimals));
  };

  const applyV3LinkedTokenAmount = async (side: LiquidityTokenSide, value: string) => {
    const requestId = v3AmountCalculationRequest.current + 1;
    v3AmountCalculationRequest.current = requestId;
    setV3AutoBudgetInput('');
    if (side === 'tokenA') setAmountA(value);
    if (side === 'tokenB') setAmountB(value);
    if (!v3SortedTokens || v3RangeCurrentTick === undefined || !tokenA || !tokenB) {
      return;
    }
    const tickLower = effectiveV3TickLower;
    const tickUpper = effectiveV3TickUpper;
    if (tickLower === undefined || tickUpper === undefined) {
      return;
    }
    const tokenAIsToken0 = v3SortedTokens.token0.address.toLowerCase() === tokenA.address.toLowerCase();
    const source = side === 'tokenA' ? (tokenAIsToken0 ? 'token0' : 'token1') : tokenAIsToken0 ? 'token1' : 'token0';
    const { calculateV3AutoAmounts } = await import('../math/v3-auto-amounts');
    if (requestId !== v3AmountCalculationRequest.current) return;
    const result = calculateV3AutoAmounts({
      source,
      value,
      tickCurrent: v3RangeCurrentTick,
      tickLower,
      tickUpper,
      token0PriceUsd: v3Token0PriceUsd,
      token1PriceUsd: v3Token1PriceUsd,
      token0Decimals: v3SortedTokens.token0.decimals,
      token1Decimals: v3SortedTokens.token1.decimals,
    });
    if (!result) {
      return;
    }
    const nextAmountA = tokenAIsToken0 ? result.amount0 : result.amount1;
    const nextAmountB = tokenAIsToken0 ? result.amount1 : result.amount0;
    // 官方式三方联动：总金额、tokenA、tokenB 任一变化，另外两个都按同一份 V3 liquidity 重算。
    setLiquidityEditedSide(undefined);
    setV3AutoBudgetInput(result.totalUsd === undefined ? '' : formatAutoAmountInput(result.totalUsd, 6));
    setAmountA(formatAutoAmountInput(nextAmountA, tokenA.decimals));
    setAmountB(formatAutoAmountInput(nextAmountB, tokenB.decimals));
  };

  return { applyV3AutoBudget, applyV3LinkedTokenAmount };
}
