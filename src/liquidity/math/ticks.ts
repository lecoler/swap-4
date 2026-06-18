const MIN_TICK = -887272;
const MAX_TICK = 887272;
const TICK_BASE = 1.0001;
const Q32 = 2n ** 32n;
const Q96 = 2n ** 96n;
const MAX_UINT256 = (1n << 256n) - 1n;

export { MAX_TICK, MIN_TICK, Q96 };

function mulShift(value: bigint, multiplier: string): bigint {
  return (value * BigInt(multiplier)) >> 128n;
}

function nearestUsableTick(tick: number, tickSpacing: number): number {
  const rounded = Math.round(tick / tickSpacing) * tickSpacing;
  return Math.max(MIN_TICK, Math.min(MAX_TICK, rounded));
}

function alignUsableTick(tick: number, tickSpacing: number, direction: 'down' | 'up'): number {
  const ratio = tick / tickSpacing;
  const aligned = direction === 'down' ? Math.floor(ratio) * tickSpacing : Math.ceil(ratio) * tickSpacing;
  return Math.max(MIN_TICK, Math.min(MAX_TICK, aligned));
}

export function getFullRangeTicks(tickSpacing: number): { tickLower: number; tickUpper: number } {
  return {
    // V3 全区间要按 fee tier 的 tickSpacing 对齐，避免 position manager 拒绝交易。
    tickLower: nearestUsableTick(MIN_TICK, tickSpacing),
    tickUpper: nearestUsableTick(MAX_TICK, tickSpacing),
  };
}

export function priceToUsableTick(input: {
  priceToken1PerToken0: string;
  token0Decimals: number;
  token1Decimals: number;
  tickSpacing: number;
  direction: 'down' | 'up';
}): number {
  const humanPrice = Number(input.priceToken1PerToken0);
  if (!Number.isFinite(humanPrice) || humanPrice <= 0) throw new Error('V3 price must be greater than 0');
  const rawPrice = humanPrice * 10 ** (input.token1Decimals - input.token0Decimals);
  if (!Number.isFinite(rawPrice) || rawPrice <= 0) throw new Error('V3 raw price is out of range');
  // 价格输入只是用户友好层；最终交易仍由 adapter 校验 tickSpacing 与上下界。
  const tick = Math.log(rawPrice) / Math.log(TICK_BASE);
  return alignUsableTick(tick, input.tickSpacing, input.direction);
}

export function tickToHumanPrice(input: {
  tick: number;
  token0Decimals: number;
  token1Decimals: number;
}): number {
  if (!Number.isInteger(input.tick) || input.tick < MIN_TICK || input.tick > MAX_TICK) throw new Error('Tick is out of range');
  const rawPrice = TICK_BASE ** input.tick;
  // V3 tick 表示原始单位价格；展示给用户时要还原为 1 token0 = ? token1 的人类单位价格。
  return rawPrice / 10 ** (input.token1Decimals - input.token0Decimals);
}

export function getSqrtRatioAtTick(tick: number): bigint {
  if (!Number.isInteger(tick) || tick < MIN_TICK || tick > MAX_TICK) throw new Error('Tick is out of range');
  const absTick = tick < 0 ? -tick : tick;

  let ratio =
    (absTick & 0x1) !== 0
      ? BigInt('0xfffcb933bd6fad37aa2d162d1a594001')
      : BigInt('0x100000000000000000000000000000000');
  if ((absTick & 0x2) !== 0) ratio = mulShift(ratio, '0xfff97272373d413259a46990580e213a');
  if ((absTick & 0x4) !== 0) ratio = mulShift(ratio, '0xfff2e50f5f656932ef12357cf3c7fdcc');
  if ((absTick & 0x8) !== 0) ratio = mulShift(ratio, '0xffe5caca7e10e4e61c3624eaa0941cd0');
  if ((absTick & 0x10) !== 0) ratio = mulShift(ratio, '0xffcb9843d60f6159c9db58835c926644');
  if ((absTick & 0x20) !== 0) ratio = mulShift(ratio, '0xff973b41fa98c081472e6896dfb254c0');
  if ((absTick & 0x40) !== 0) ratio = mulShift(ratio, '0xff2ea16466c96a3843ec78b326b52861');
  if ((absTick & 0x80) !== 0) ratio = mulShift(ratio, '0xfe5dee046a99a2a811c461f1969c3053');
  if ((absTick & 0x100) !== 0) ratio = mulShift(ratio, '0xfcbe86c7900a88aedcffc83b479aa3a4');
  if ((absTick & 0x200) !== 0) ratio = mulShift(ratio, '0xf987a7253ac413176f2b074cf7815e54');
  if ((absTick & 0x400) !== 0) ratio = mulShift(ratio, '0xf3392b0822b70005940c7a398e4b70f3');
  if ((absTick & 0x800) !== 0) ratio = mulShift(ratio, '0xe7159475a2c29b7443b29c7fa6e889d9');
  if ((absTick & 0x1000) !== 0) ratio = mulShift(ratio, '0xd097f3bdfd2022b8845ad8f792aa5825');
  if ((absTick & 0x2000) !== 0) ratio = mulShift(ratio, '0xa9f746462d870fdf8a65dc1f90e061e5');
  if ((absTick & 0x4000) !== 0) ratio = mulShift(ratio, '0x70d869a156d2a1b890bb3df62baf32f7');
  if ((absTick & 0x8000) !== 0) ratio = mulShift(ratio, '0x31be135f97d08fd981231505542fcfa6');
  if ((absTick & 0x10000) !== 0) ratio = mulShift(ratio, '0x9aa508b5b7a84e1c677de54f3e99bc9');
  if ((absTick & 0x20000) !== 0) ratio = mulShift(ratio, '0x5d6af8dedb81196699c329225ee604');
  if ((absTick & 0x40000) !== 0) ratio = mulShift(ratio, '0x2216e584f5fa1ea926041bedfe98');
  if ((absTick & 0x80000) !== 0) ratio = mulShift(ratio, '0x48a170391f7dc42444e8fa2');

  if (tick > 0) ratio = MAX_UINT256 / ratio;

  return ratio % Q32 > 0n ? ratio / Q32 + 1n : ratio / Q32;
}

function maxLiquidityForAmount0(sqrtRatioAX96: bigint, sqrtRatioBX96: bigint, amount0: bigint): bigint {
  if (sqrtRatioAX96 > sqrtRatioBX96) [sqrtRatioAX96, sqrtRatioBX96] = [sqrtRatioBX96, sqrtRatioAX96];
  return (amount0 * sqrtRatioAX96 * sqrtRatioBX96) / (Q96 * (sqrtRatioBX96 - sqrtRatioAX96));
}

function maxLiquidityForAmount1(sqrtRatioAX96: bigint, sqrtRatioBX96: bigint, amount1: bigint): bigint {
  if (sqrtRatioAX96 > sqrtRatioBX96) [sqrtRatioAX96, sqrtRatioBX96] = [sqrtRatioBX96, sqrtRatioAX96];
  return (amount1 * Q96) / (sqrtRatioBX96 - sqrtRatioAX96);
}

export function maxLiquidityForAmounts(input: {
  sqrtRatioCurrentX96: bigint;
  sqrtRatioAX96: bigint;
  sqrtRatioBX96: bigint;
  amount0: bigint;
  amount1: bigint;
}): bigint {
  let sqrtRatioAX96 = input.sqrtRatioAX96;
  let sqrtRatioBX96 = input.sqrtRatioBX96;
  if (sqrtRatioAX96 === sqrtRatioBX96) throw new Error('CL price range must not be empty');
  if (sqrtRatioAX96 > sqrtRatioBX96) [sqrtRatioAX96, sqrtRatioBX96] = [sqrtRatioBX96, sqrtRatioAX96];

  // CL 池低于区间只消耗 token0，高于区间只消耗 token1，区间内取两侧金额可形成的较小 liquidity。
  if (input.sqrtRatioCurrentX96 <= sqrtRatioAX96) {
    return maxLiquidityForAmount0(sqrtRatioAX96, sqrtRatioBX96, input.amount0);
  }
  if (input.sqrtRatioCurrentX96 < sqrtRatioBX96) {
    const liquidity0 = maxLiquidityForAmount0(input.sqrtRatioCurrentX96, sqrtRatioBX96, input.amount0);
    const liquidity1 = maxLiquidityForAmount1(sqrtRatioAX96, input.sqrtRatioCurrentX96, input.amount1);
    return liquidity0 < liquidity1 ? liquidity0 : liquidity1;
  }
  return maxLiquidityForAmount1(sqrtRatioAX96, sqrtRatioBX96, input.amount1);
}

function amount0ForLiquidity(sqrtRatioAX96: bigint, sqrtRatioBX96: bigint, liquidity: bigint): bigint {
  if (sqrtRatioAX96 > sqrtRatioBX96) [sqrtRatioAX96, sqrtRatioBX96] = [sqrtRatioBX96, sqrtRatioAX96];
  return (liquidity * (sqrtRatioBX96 - sqrtRatioAX96) * Q96) / (sqrtRatioBX96 * sqrtRatioAX96);
}

function amount1ForLiquidity(sqrtRatioAX96: bigint, sqrtRatioBX96: bigint, liquidity: bigint): bigint {
  if (sqrtRatioAX96 > sqrtRatioBX96) [sqrtRatioAX96, sqrtRatioBX96] = [sqrtRatioBX96, sqrtRatioAX96];
  return (liquidity * (sqrtRatioBX96 - sqrtRatioAX96)) / Q96;
}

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
  const sqrtCurrent = getSqrtRatioAtTick(input.tickCurrent);
  const sqrtLower = getSqrtRatioAtTick(input.tickLower);
  const sqrtUpper = getSqrtRatioAtTick(input.tickUpper);
  const sampleAmount0 = Number(amount0ForLiquidity(sqrtCurrent, sqrtUpper, sampleLiquidity)) / 10 ** input.token0Decimals;
  const sampleAmount1 = Number(amount1ForLiquidity(sqrtLower, sqrtCurrent, sampleLiquidity)) / 10 ** input.token1Decimals;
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

export function getAmountsForLiquidity(input: {
  sqrtRatioCurrentX96: bigint;
  tickLower: number;
  tickUpper: number;
  liquidity: bigint;
}): { amount0: bigint; amount1: bigint } {
  if (input.liquidity <= 0n) return { amount0: 0n, amount1: 0n };
  const sqrtRatioAX96 = getSqrtRatioAtTick(input.tickLower);
  const sqrtRatioBX96 = getSqrtRatioAtTick(input.tickUpper);

  // CL/V3 仓位按当前价格位置拆分：低于区间全是 token0，高于区间全是 token1，区间内两侧都有。
  if (input.sqrtRatioCurrentX96 <= sqrtRatioAX96) {
    return {
      amount0: amount0ForLiquidity(sqrtRatioAX96, sqrtRatioBX96, input.liquidity),
      amount1: 0n,
    };
  }
  if (input.sqrtRatioCurrentX96 < sqrtRatioBX96) {
    return {
      amount0: amount0ForLiquidity(input.sqrtRatioCurrentX96, sqrtRatioBX96, input.liquidity),
      amount1: amount1ForLiquidity(sqrtRatioAX96, input.sqrtRatioCurrentX96, input.liquidity),
    };
  }
  return {
    amount0: 0n,
    amount1: amount1ForLiquidity(sqrtRatioAX96, sqrtRatioBX96, input.liquidity),
  };
}
