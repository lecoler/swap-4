export const MIN_TICK = -887272;
export const MAX_TICK = 887272;
export const TICK_BASE = 1.0001;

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
