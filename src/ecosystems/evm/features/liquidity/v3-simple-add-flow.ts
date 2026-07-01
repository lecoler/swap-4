import { priceToUsableTick } from './math/tick-price';

export type V3RangeMode = 'recommended' | 'full' | 'manual';

export const V3_RECOMMENDED_RANGE_PERCENT = 50;
export const V3_RANGE_PRESET_PERCENTS = [10, 20, 50] as const;

export function shouldUseCompactV3AddFlow(options: { canBuildV3Action: boolean }): boolean {
  return options.canBuildV3Action;
}

export function getDefaultV3RangeMode(options: {
  canBuildV3Action: boolean;
  hasCurrentPrice: boolean;
  poolNeedsInitialization?: boolean;
}): V3RangeMode {
  if (!options.canBuildV3Action) return 'full';
  if (options.poolNeedsInitialization) return 'full';
  return options.hasCurrentPrice ? 'recommended' : 'full';
}

export function deriveToken1PerToken0PriceFromUsd(input: {
  token0PriceUsd: number | undefined;
  token1PriceUsd: number | undefined;
}): number | undefined {
  if (!input.token0PriceUsd || !input.token1PriceUsd || input.token0PriceUsd <= 0 || input.token1PriceUsd <= 0) return undefined;
  const price = input.token0PriceUsd / input.token1PriceUsd;
  return Number.isFinite(price) && price > 0 ? price : undefined;
}

export function deriveV3CurrentTickFromPrice(input: {
  priceToken1PerToken0: number | undefined;
  token0Decimals: number;
  token1Decimals: number;
}): number | undefined {
  if (!input.priceToken1PerToken0 || input.priceToken1PerToken0 <= 0) return undefined;
  try {
    return priceToUsableTick({
      priceToken1PerToken0: String(input.priceToken1PerToken0),
      token0Decimals: input.token0Decimals,
      token1Decimals: input.token1Decimals,
      tickSpacing: 1,
      direction: 'down',
    });
  } catch {
    return undefined;
  }
}
