import { describe, expect, it } from 'vitest';
import {
  clearInternalModeLoaderCacheForTests,
  loadInternalMode,
} from '../../src/ecosystems/evm/features/swap/page/internal-mode-loaders';

describe('internal mode loaders', () => {
  it('loads fourmeme mode lazily and caches the promise', async () => {
    clearInternalModeLoaderCacheForTests();
    const first = loadInternalMode('fourmeme');
    const second = loadInternalMode('fourmeme');

    expect(first).toBe(second);
    const loaded = await first;

    expect(loaded.kind).toBe('fourmeme');
    if (loaded.kind !== 'fourmeme') throw new Error('Expected fourmeme mode');
    expect(typeof loaded.module.buildFourMemeInitPlan).toBe('function');
  });

  it('loads flap mode lazily', async () => {
    clearInternalModeLoaderCacheForTests();
    const loaded = await loadInternalMode('flap');

    expect(loaded.kind).toBe('flap');
    if (loaded.kind !== 'flap') throw new Error('Expected flap mode');
    expect(typeof loaded.module.buildFlapAmountRefreshPlan).toBe('function');
  });

  it('loads openfour mode lazily', async () => {
    clearInternalModeLoaderCacheForTests();
    const loaded = await loadInternalMode('openfour');

    expect(loaded.kind).toBe('openfour');
    if (loaded.kind !== 'openfour') throw new Error('Expected openfour mode');
    expect(typeof loaded.module.buildOpenFourInitPlan).toBe('function');
  });

  it('loads Cheese mode lazily', async () => {
    clearInternalModeLoaderCacheForTests();
    const loaded = await loadInternalMode('cheese');

    expect(loaded.kind).toBe('cheese');
    if (loaded.kind !== 'cheese') throw new Error('Expected Cheese mode');
    expect(typeof loaded.module.buildCheeseInitPlan).toBe('function');
    expect(typeof loaded.module.buildCheeseAmountRefreshPlan).toBe('function');
  });
});
