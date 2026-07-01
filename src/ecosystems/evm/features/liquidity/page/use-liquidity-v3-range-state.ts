import { useRef, useState } from 'preact/hooks';
import type { LiquidityV3AddMode } from '../types';
import {
  V3_RECOMMENDED_RANGE_PERCENT,
  type V3RangeMode,
} from '../v3-simple-add-flow';

export function useLiquidityV3RangeState() {
  const [v3AddMode, setV3AddMode] = useState<LiquidityV3AddMode>('mint');
  const [tickLowerInput, setTickLowerInput] = useState('');
  const [tickUpperInput, setTickUpperInput] = useState('');
  const [priceLowerInput, setPriceLowerInput] = useState('');
  const [priceUpperInput, setPriceUpperInput] = useState('');
  const [initialPriceInput, setInitialPriceInput] = useState('');
  const [v3InitialPriceInverted, setV3InitialPriceInverted] = useState(false);
  const [v3AutoBudgetInput, setV3AutoBudgetInput] = useState('');
  const [v3RangeMode, setV3RangeMode] = useState<V3RangeMode>('full');
  const [v3RecommendedRangePercent, setV3RecommendedRangePercent] = useState(V3_RECOMMENDED_RANGE_PERCENT);
  const [v3CustomRangePercentInput, setV3CustomRangePercentInput] = useState('');
  // V3 金额联动走动态 import，使用序号防止过期计算覆盖最新输入。
  const v3AmountCalculationRequest = useRef(0);

  return {
    v3AddMode,
    setV3AddMode,
    tickLowerInput,
    setTickLowerInput,
    tickUpperInput,
    setTickUpperInput,
    priceLowerInput,
    setPriceLowerInput,
    priceUpperInput,
    setPriceUpperInput,
    initialPriceInput,
    setInitialPriceInput,
    v3InitialPriceInverted,
    setV3InitialPriceInverted,
    v3AutoBudgetInput,
    setV3AutoBudgetInput,
    v3RangeMode,
    setV3RangeMode,
    v3RecommendedRangePercent,
    setV3RecommendedRangePercent,
    v3CustomRangePercentInput,
    setV3CustomRangePercentInput,
    v3AmountCalculationRequest,
  };
}
