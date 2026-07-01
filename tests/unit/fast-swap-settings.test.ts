import { describe, expect, it } from 'vitest';
import { getStoredFastSwapEnabled, storeFastSwapEnabled } from '../../src/ecosystems/evm/domains/wallet/fast-swap-settings';

function storage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
  };
}

describe('fast-swap-settings', () => {
  it('defaults to disabled', () => {
    expect(getStoredFastSwapEnabled(storage())).toBe(false);
  });

  it('stores the global fast swap preference', () => {
    const target = storage();
    storeFastSwapEnabled(true, target);
    expect(getStoredFastSwapEnabled(target)).toBe(true);

    storeFastSwapEnabled(false, target);
    expect(getStoredFastSwapEnabled(target)).toBe(false);
  });
});
