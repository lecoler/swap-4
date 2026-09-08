import { getFullRangeTicks, MAX_TICK, MIN_TICK, priceToUsableTick } from './tick-price';
import type { V3RangeMode } from '../v3-simple-add-flow';

export type V3ManualRangeSource = 'price' | 'ticks';
export interface V3TickRange { tickLower: number; tickUpper: number; }
export interface V3RangeInput {
  mode: V3RangeMode;
  manualSource: V3ManualRangeSource;
  priceLowerInput: string;
  priceUpperInput: string;
  tickLowerInput: string;
  tickUpperInput: string;
  tickSpacing?: number;
  token0Decimals?: number;
  token1Decimals?: number;
}

export function isUsableV3TickRange(
  tickLower: number,
  tickUpper: number,
  tickSpacing: number): boolean {
  return Number.isInteger(tickSpacing) && tickSpacing > 0
    && Number.isInteger(tickLower) && Number.isInteger(tickUpper)
    && tickLower >= MIN_TICK && tickUpper <= MAX_TICK && tickLower < tickUpper
    && tickLower % tickSpacing === 0 && tickUpper % tickSpacing === 0;
}

/** The UI and submit path resolve the same visible range; invalid drafts have no executable fallback. */
export function resolveV3Range(input: V3RangeInput): V3TickRange | undefined {
  const spacing = input.tickSpacing;
  if (!spacing || !Number.isInteger(spacing) || spacing <= 0) return undefined;
  if (input.mode === 'full') return getFullRangeTicks(spacing);
  let range: V3TickRange;
  if (input.mode === 'manual' && input.manualSource === 'price') {
    const lower = Number(input.priceLowerInput);
    const upper = Number(input.priceUpperInput);
    if (!input.priceLowerInput.trim() || !input.priceUpperInput.trim()
      || !Number.isFinite(lower) || !Number.isFinite(upper) || lower <= 0 || lower >= upper
      || input.token0Decimals === undefined || input.token1Decimals === undefined) return undefined;
    try {
      const common = { token0Decimals: input.token0Decimals, token1Decimals: input.token1Decimals, tickSpacing: spacing };
      range = {
        tickLower: priceToUsableTick({ ...common, priceToken1PerToken0: input.priceLowerInput, direction: 'down' }),
        tickUpper: priceToUsableTick({ ...common, priceToken1PerToken0: input.priceUpperInput, direction: 'up' }),
      };
    } catch { return undefined; }
  } else {
    if (!/^-?\d+$/.test(input.tickLowerInput.trim()) || !/^-?\d+$/.test(input.tickUpperInput.trim())) return undefined;
    range = { tickLower: Number(input.tickLowerInput), tickUpper: Number(input.tickUpperInput) };
  }
  return isUsableV3TickRange(range.tickLower, range.tickUpper, spacing) ? range : undefined;
}
