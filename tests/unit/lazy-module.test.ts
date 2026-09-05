import { describe, expect, it, vi } from 'vitest';
import { createLazyModuleLoader } from '../../src/shared/async/lazy-module';

describe('lazy module lifecycle', () => {
  it('does not start work until requested and shares concurrent and completed loads', async () => {
    let resolve!: (value: { ready: boolean }) => void;
    const factory = vi.fn(() => new Promise<{ ready: boolean }>((done) => { resolve = done; }));
    const load = /* @__PURE__ */ createLazyModuleLoader(factory);
    expect(factory).not.toHaveBeenCalled();
    const first = load();
    expect(load()).toBe(first);
    resolve({ ready: true });
    await expect(first).resolves.toEqual({ ready: true });
    expect(load()).toBe(first);
    expect(factory).toHaveBeenCalledTimes(1);
  });

  it('preserves the failure for all callers and retries on the next intent', async () => {
    const failure = new Error('chunk unavailable');
    const factory = vi.fn<() => Promise<string>>()
      .mockRejectedValueOnce(failure)
      .mockResolvedValueOnce('recovered');
    const load = /* @__PURE__ */ createLazyModuleLoader(factory);
    const first = load();
    const second = load();
    await expect(first).rejects.toBe(failure);
    await expect(second).rejects.toBe(failure);
    await expect(load()).resolves.toBe('recovered');
    expect(factory).toHaveBeenCalledTimes(2);
  });
});
