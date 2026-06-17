export type V3RangeMode = 'recommended' | 'full' | 'manual';

export const V3_RECOMMENDED_RANGE_PERCENT = 50;

export function shouldUseCompactV3AddFlow(options: { canBuildV3Action: boolean }): boolean {
  return options.canBuildV3Action;
}

export function getDefaultV3RangeMode(options: {
  canBuildV3Action: boolean;
  hasCurrentPrice: boolean;
}): V3RangeMode {
  if (!options.canBuildV3Action) return 'full';
  return options.hasCurrentPrice ? 'recommended' : 'full';
}
