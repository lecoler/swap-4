import { MAX_TICK, MIN_TICK } from './tick-price';

const Q32 = 2n ** 32n;
const Q96 = 2n ** 96n;
const MAX_UINT256 = (1n << 256n) - 1n;
const BASIS_POINTS = 10_000n;

export { MAX_TICK, MIN_TICK, Q96 };
export { getFullRangeTicks, priceToUsableTick, tickToHumanPrice } from './tick-price';

function mulShift(value: bigint, multiplier: string): bigint {
  return (value * BigInt(multiplier)) >> 128n;
}

function sqrt(value: bigint): bigint {
  if (value < 0n) throw new Error('square root only supports positive integers');
  if (value < 2n) return value;
  let x0 = value / 2n;
  let x1 = (x0 + value / x0) / 2n;
  while (x1 < x0) {
    x0 = x1;
    x1 = (x0 + value / x0) / 2n;
  }
  return x0;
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

export function getBurnAmountsWithSlippage(input: {
  sqrtRatioCurrentX96: bigint;
  tickLower: number;
  tickUpper: number;
  liquidity: bigint;
  slippageBps: number;
}): { amount0: bigint; amount1: bigint } {
  const safeBps = BigInt(Math.max(0, Math.min(10_000, Math.floor(input.slippageBps))));
  const currentPriceX192 = input.sqrtRatioCurrentX96 * input.sqrtRatioCurrentX96;
  const sqrtRatioLowerX96 = sqrt((currentPriceX192 * (BASIS_POINTS - safeBps)) / BASIS_POINTS) || 1n;
  const sqrtRatioUpperX96 = sqrt((currentPriceX192 * (BASIS_POINTS + safeBps)) / BASIS_POINTS);
  // 与官方 V3 SDK 的 burnAmountsWithSlippage 一致：token0 取价格上移后的较小值，token1 取价格下移后的较小值。
  const upperAmounts = getAmountsForLiquidity({ ...input, sqrtRatioCurrentX96: sqrtRatioUpperX96 });
  const lowerAmounts = getAmountsForLiquidity({ ...input, sqrtRatioCurrentX96: sqrtRatioLowerX96 });
  return { amount0: upperAmounts.amount0, amount1: lowerAmounts.amount1 };
}
