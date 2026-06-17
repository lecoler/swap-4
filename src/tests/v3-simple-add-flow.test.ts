import { describe, expect, it } from 'vitest';
import {
  V3_RECOMMENDED_RANGE_PERCENT,
  getDefaultV3RangeMode,
  shouldUseCompactV3AddFlow,
} from '../liquidity/v3-simple-add-flow';

describe('v3-simple-add-flow', () => {
  it('uses a conservative recommended range for simple V3 adds', () => {
    expect(V3_RECOMMENDED_RANGE_PERCENT).toBe(50);
  });

  it('defaults to recommended only when a current pool price is available', () => {
    expect(getDefaultV3RangeMode({ canBuildV3Action: true, hasCurrentPrice: true })).toBe('recommended');
    expect(getDefaultV3RangeMode({ canBuildV3Action: true, hasCurrentPrice: false })).toBe('full');
  });

  it('enables the compact flow only for V3 add liquidity', () => {
    expect(shouldUseCompactV3AddFlow({ canBuildV3Action: true })).toBe(true);
    expect(shouldUseCompactV3AddFlow({ canBuildV3Action: false })).toBe(false);
  });
});
