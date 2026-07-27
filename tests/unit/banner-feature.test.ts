import { beforeEach, describe, expect, it, vi } from 'vitest';

const { loadActiveStaticBanner } = vi.hoisted(() => ({
  loadActiveStaticBanner: vi.fn(),
}));

vi.mock('../../src/shared/static-data/banner-runtime', () => ({
  loadActiveStaticBanner,
  loadCachedActiveStaticBanner: vi.fn(),
}));

describe('banner feature requests', () => {
  beforeEach(() => {
    vi.resetModules();
    loadActiveStaticBanner.mockReset();
  });

  it('shares only an in-flight request', async () => {
    let resolveRequest: ((value: undefined) => void) | undefined;
    const request = new Promise<undefined>((resolve) => {
      resolveRequest = resolve;
    });
    loadActiveStaticBanner.mockReturnValue(request);
    const feature = await import('../../src/shared/components/swap/banner-feature');

    const preload = feature.preloadActiveStaticBanner();
    expect(feature.loadActiveStaticBanner()).toBe(preload);
    resolveRequest?.(undefined);
    await preload;
    expect(loadActiveStaticBanner).toHaveBeenCalledTimes(1);
  });

  it('starts a fresh request after the previous request settles', async () => {
    loadActiveStaticBanner.mockResolvedValue(undefined);
    const feature = await import('../../src/shared/components/swap/banner-feature');

    await feature.preloadActiveStaticBanner();
    await feature.loadActiveStaticBanner({ refreshPayload: true });

    expect(loadActiveStaticBanner).toHaveBeenCalledTimes(2);
    expect(loadActiveStaticBanner).toHaveBeenLastCalledWith({ refreshPayload: true });
  });

  it('clears a failed request so a later load can recover', async () => {
    loadActiveStaticBanner
      .mockRejectedValueOnce(new Error('temporary failure'))
      .mockResolvedValueOnce(undefined);
    const feature = await import('../../src/shared/components/swap/banner-feature');

    await expect(feature.preloadActiveStaticBanner()).rejects.toThrow('temporary failure');
    await expect(feature.loadActiveStaticBanner()).resolves.toBeUndefined();
    expect(loadActiveStaticBanner).toHaveBeenCalledTimes(2);
  });
});
