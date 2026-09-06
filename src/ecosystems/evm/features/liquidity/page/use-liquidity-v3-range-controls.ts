import { useEffect, useRef } from 'preact/hooks';
import { getFullRangeTicks, priceToUsableTick } from '../math/tick-price';
import type { V3SortedTokens } from '../math/v3-price';
import { V3_RECOMMENDED_RANGE_PERCENT, getDefaultV3RangeMode, type V3RangeMode } from '../v3-simple-add-flow';
import type { useLiquidityV3RangeState } from './use-liquidity-v3-range-state';
import { formatRangePriceInput, formatInvertedPriceInput, parseV3RangePercentInput } from './liquidity-input-format';

interface RangeControlInput extends Pick<ReturnType<typeof useLiquidityV3RangeState>, 'v3RangeMode' | 'v3RecommendedRangePercent' | 'setV3RangeMode' | 'setV3RecommendedRangePercent' | 'setV3CustomRangePercentInput' | 'setPriceLowerInput' | 'setPriceUpperInput' | 'setTickLowerInput' | 'setTickUpperInput' | 'setInitialPriceInput'> {
  v3SortedTokens?: V3SortedTokens;
  selectedFeeTier?: { tickSpacing?: number };
  v3RangeCurrentPrice?: number;
  canBuildV3Action: boolean;
  currentQueryKey: string;
  poolStatus?: string;
  v3PoolNeedsInitialization: boolean;
  useInvertedV3InitialPrice: boolean;
}

export function useLiquidityV3RangeControls(input: RangeControlInput) {
  const {
    v3SortedTokens,
    selectedFeeTier,
    v3RangeCurrentPrice,
    canBuildV3Action,
    currentQueryKey,
    poolStatus,
    v3PoolNeedsInitialization,
    useInvertedV3InitialPrice,
    v3RangeMode,
    v3RecommendedRangePercent,
    setV3RangeMode,
    setV3RecommendedRangePercent,
    setV3CustomRangePercentInput,
    setPriceLowerInput,
    setPriceUpperInput,
    setTickLowerInput,
    setTickUpperInput,
    setInitialPriceInput,
  } = input;
  const lastAppliedV3DefaultKey = useRef('');
  const syncV3PriceTick = (side: 'lower' | 'upper', value: string) => {
    if (side === 'lower') setPriceLowerInput(value);
    if (side === 'upper') setPriceUpperInput(value);
    if (!v3SortedTokens || !selectedFeeTier?.tickSpacing || !value.trim()) return;
    try {
      const nextTick = priceToUsableTick({
        priceToken1PerToken0: value,
        token0Decimals: v3SortedTokens.token0.decimals,
        token1Decimals: v3SortedTokens.token1.decimals,
        tickSpacing: selectedFeeTier.tickSpacing,
        direction: side === 'lower' ? 'down' : 'up',
      });
      if (side === 'lower') setTickLowerInput(String(nextTick));
      if (side === 'upper') setTickUpperInput(String(nextTick));
    } catch {
      // 用户输入中间态不打断输入，提交时仍由 tick 校验兜底。
    }
  };

  const applyV3RangeMode = (
    mode: V3RangeMode,
    recommendedRangePercent = v3RecommendedRangePercent,
    source: 'preset' | 'custom' = 'preset',
  ) => {
    setV3RangeMode(mode);
    if (mode === 'recommended') {
      setV3RecommendedRangePercent(recommendedRangePercent);
      if (source === 'preset') setV3CustomRangePercentInput('');
    }
    if (mode === 'manual') return;
    if (!selectedFeeTier?.tickSpacing) return;
    if (mode === 'full' || !v3RangeCurrentPrice) {
      const fullRange = getFullRangeTicks(selectedFeeTier.tickSpacing);
      setPriceLowerInput('');
      setPriceUpperInput('');
      setTickLowerInput(String(fullRange.tickLower));
      setTickUpperInput(String(fullRange.tickUpper));
      return;
    }
    // 快捷比例按钮只影响推荐区间宽度，仍复用价格到 tick 的统一转换。
    const normalizedPercent = parseV3RangePercentInput(String(recommendedRangePercent)) ?? V3_RECOMMENDED_RANGE_PERCENT;
    if (normalizedPercent === 100) {
      const fullRange = getFullRangeTicks(selectedFeeTier.tickSpacing);
      // 100% 的下边界是 0，不能继续走价格到 tick 的正数转换，直接固定到协议最小 tick。
      setPriceLowerInput('0');
      setTickLowerInput(String(fullRange.tickLower));
      syncV3PriceTick('upper', formatRangePriceInput(v3RangeCurrentPrice * 2));
      return;
    }
    const ratio = normalizedPercent / 100;
    syncV3PriceTick('lower', formatRangePriceInput(v3RangeCurrentPrice * (1 - ratio)));
    syncV3PriceTick('upper', formatRangePriceInput(v3RangeCurrentPrice * (1 + ratio)));
  };

  const applyV3CustomRangePercentInput = (value: string) => {
    const parsed = Number(value.trim());
    // 大于 100 的输入即时收敛到上限，0 和负数保留原文等待用户继续编辑。
    const nextValue = Number.isFinite(parsed) && parsed > 100 ? '100' : value;
    setV3CustomRangePercentInput(nextValue);
    const percent = parseV3RangePercentInput(nextValue);
    if (percent === undefined) return;
    applyV3RangeMode('recommended', percent, 'custom');
  };

  const applyInitialPriceInput = (value: string) => {
    if (!useInvertedV3InitialPrice) {
      setInitialPriceInput(value);
      return;
    }
    // 用户切到反向分母时输入的是 1 token1 = ? token0，提交前需要倒回协议固定的 1 token0 = ? token1。
    setInitialPriceInput(formatInvertedPriceInput(value));
  };

  useEffect(() => {
    if (!canBuildV3Action) {
      lastAppliedV3DefaultKey.current = '';
      return;
    }
    if (v3RangeMode === 'manual') return;
    const priceKey = v3PoolNeedsInitialization ? 'initializing' : v3RangeCurrentPrice ?? 'none';
    const nextKey = `${currentQueryKey}:${poolStatus ?? 'none'}:${priceKey}`;
    if (nextKey === lastAppliedV3DefaultKey.current) return;
    lastAppliedV3DefaultKey.current = nextKey;
    applyV3RangeMode(
      getDefaultV3RangeMode({
        canBuildV3Action,
        hasCurrentPrice: Boolean(v3RangeCurrentPrice),
        poolNeedsInitialization: v3PoolNeedsInitialization,
      }),
    );
  }, [canBuildV3Action, currentQueryKey, poolStatus, selectedFeeTier?.tickSpacing, v3PoolNeedsInitialization, v3RangeCurrentPrice, v3RangeMode, v3RecommendedRangePercent]);

  return { syncV3PriceTick, applyV3RangeMode, applyV3CustomRangePercentInput, applyInitialPriceInput };
}
