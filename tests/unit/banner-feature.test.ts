import { beforeEach, describe, expect, it, vi } from 'vitest';

const { loadActiveStaticBanner } = vi.hoisted(() => ({
  loadActiveStaticBanner: vi.fn(),
}));

vi.mock('../../src/shared/static-data/banner-runtime', () => ({
  loadActiveStaticBanner,
  loadCachedActiveStaticBanner: vi.fn(),
}));

describe('banner feature preloading', () => {
  beforeEach(() => {
    vi.resetModules();
    loadActiveStaticBanner.mockReset();
  });

  it('shares the branded-loading preload with the mounted swap page', async () => {
    const request = Promise.resolve(undefined);
    loadActiveStaticBanner.mockReturnValue(request);
    const feature = await import('../../src/shared/components/swap/banner-feature');

    const preload = feature.preloadActiveStaticBanner();
    expect(feature.loadActiveStaticBanner()).toBe(preload);
    await preload;
    expect(loadActiveStaticBanner).toHaveBeenCalledTimes(1);
  });

  it('starts a fresh request when the user retries', async () => {
    loadActiveStaticBanner.mockResolvedValue(undefined);
    const feature = await import('../../src/shared/components/swap/banner-feature');

    await feature.preloadActiveStaticBanner();
    await feature.loadActiveStaticBanner({ force: true });

    expect(loadActiveStaticBanner).toHaveBeenCalledTimes(2);
  });

  it('clears a failed preload so page mounting can recover', async () => {
    loadActiveStaticBanner
      .mockRejectedValueOnce(new Error('temporary failure'))
      .mockResolvedValueOnce(undefined);
    const feature = await import('../../src/shared/components/swap/banner-feature');

    await expect(feature.preloadActiveStaticBanner()).rejects.toThrow('temporary failure');
    await expect(feature.loadActiveStaticBanner()).resolves.toBeUndefined();
    expect(loadActiveStaticBanner).toHaveBeenCalledTimes(2);
  });
});
