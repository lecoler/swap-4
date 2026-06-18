import { getAmountsForLiquidity, getSqrtRatioAtTick } from './ticks';

export function calculateV3AutoAmountsFromUsdBudget(input: {
  usdBudget: string;
  tickCurrent: number;
  tickLower: number;
  tickUpper: number;
  token0PriceUsd: number | undefined;
  token1PriceUsd: number | undefined;
  token0Decimals: number;
  token1Decimals: number;
}): { amount0: number; amount1: number; amount0Usd: number; amount1Usd: number } | undefined {
  const result = calculateV3AutoAmounts({
    source: 'budget',
    value: input.usdBudget,
    tickCurrent: input.tickCurrent,
    tickLower: input.tickLower,
    tickUpper: input.tickUpper,
    token0PriceUsd: input.token0PriceUsd,
    token1PriceUsd: input.token1PriceUsd,
    token0Decimals: input.token0Decimals,
    token1Decimals: input.token1Decimals,
  });
  if (!result || result.amount0Usd === undefined || result.amount1Usd === undefined) return undefined;
  return {
    amount0: result.amount0,
    amount1: result.amount1,
    amount0Usd: result.amount0Usd,
    amount1Usd: result.amount1Usd,
  };
}

export function calculateV3AutoAmounts(input: {
  source: 'budget' | 'token0' | 'token1';
  value: string;
  tickCurrent: number;
  tickLower: number;
  tickUpper: number;
  token0PriceUsd: number | undefined;
  token1PriceUsd: number | undefined;
  token0Decimals: number;
  token1Decimals: number;
}): { amount0: number; amount1: number; amount0Usd?: number; amount1Usd?: number; totalUsd?: number } | undefined {
  const value = Number(input.value);
  if (!Number.isFinite(value) || value <= 0) return undefined;
  const token0PriceUsd = input.token0PriceUsd;
  const token1PriceUsd = input.token1PriceUsd;
  const hasUsdPrices = token0PriceUsd !== undefined && token1PriceUsd !== undefined && token0PriceUsd > 0 && token1PriceUsd > 0;
  if (input.source === 'budget' && !hasUsdPrices) return undefined;
  if (input.tickLower >= input.tickUpper) return undefined;

  const buildResult = (amount0: number, amount1: number) => {
    const amount0Usd = token0PriceUsd && token0PriceUsd > 0 ? amount0 * token0PriceUsd : undefined;
    const amount1Usd = token1PriceUsd && token1PriceUsd > 0 ? amount1 * token1PriceUsd : undefined;
    return {
      amount0,
      amount1,
      amount0Usd,
      amount1Usd,
      totalUsd: amount0Usd !== undefined && amount1Usd !== undefined ? amount0Usd + amount1Usd : undefined,
    };
  };

  // 当前价在区间下方时，V3 仓位只需要 token0；在区间上方时，只需要 token1。
  if (input.tickCurrent <= input.tickLower) {
    const amount0 = input.source === 'budget' ? value / token0PriceUsd! : input.source === 'token0' ? value : 0;
    const amount1 = input.source === 'token1' ? value : 0;
    return buildResult(amount0, amount1);
  }
  if (input.tickCurrent >= input.tickUpper) {
    const amount0 = input.source === 'token0' ? value : 0;
    const amount1 = input.source === 'budget' ? value / token1PriceUsd! : input.source === 'token1' ? value : 0;
    return buildResult(amount0, amount1);
  }

  const sampleLiquidity = 10n ** 24n;
  const sample = getAmountsForLiquidity({
    sqrtRatioCurrentX96: getSqrtRatioAtTick(input.tickCurrent),
    tickLower: input.tickLower,
    tickUpper: input.tickUpper,
    liquidity: sampleLiquidity,
  });
  const sampleAmount0 = Number(sample.amount0) / 10 ** input.token0Decimals;
  const sampleAmount1 = Number(sample.amount1) / 10 ** input.token1Decimals;
  const sampleUsd = hasUsdPrices ? sampleAmount0 * token0PriceUsd + sampleAmount1 * token1PriceUsd : undefined;
  if (input.source === 'budget' && (!sampleUsd || !Number.isFinite(sampleUsd) || sampleUsd <= 0)) return undefined;

  // 区间内三个输入本质上都在确定同一份 liquidity：预算按总价值缩放，单个 token 可不依赖 USD 价格直接按该侧数量缩放。
  const scale =
    input.source === 'budget'
      ? value / (sampleUsd ?? 1)
      : input.source === 'token0'
        ? value / sampleAmount0
        : value / sampleAmount1;
  if (!Number.isFinite(scale) || scale <= 0) return undefined;
  const amount0 = sampleAmount0 * scale;
  const amount1 = sampleAmount1 * scale;
  return buildResult(amount0, amount1);
}
