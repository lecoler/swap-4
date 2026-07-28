import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  GlobalRefreshScheduler,
  requestDelayedRefreshIdleCallback,
  requestRefreshIdleCallback,
} from '../../src/shared/scheduler/global-refresh-scheduler';

function setDocumentHidden(hidden: boolean): void {
  Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: hidden ? 'hidden' : 'visible' });
}

describe('GlobalRefreshScheduler', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
    setDocumentHidden(false);
  });

  afterEach(() => {
    localStorage.clear();
    vi.useRealTimers();
    setDocumentHidden(false);
  });

  it('runs only the nearest due task with one timer tick', async () => {
    const scheduler = new GlobalRefreshScheduler();
    const fast = vi.fn();
    const slow = vi.fn();

    scheduler.register({ id: 'slow', intervalMs: 1_000, run: slow });
    scheduler.register({ id: 'fast', intervalMs: 500, run: fast });

    await vi.advanceTimersByTimeAsync(499);
    expect(fast).not.toHaveBeenCalled();
    expect(slow).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(fast).toHaveBeenCalledOnce();
    expect(slow).not.toHaveBeenCalled();

    scheduler.dispose();
  });

  it('skips an in-flight task until the previous run settles', async () => {
    const scheduler = new GlobalRefreshScheduler();
    let resolveRun: (() => void) | undefined;
    const run = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveRun = resolve;
        }),
    );

    scheduler.register({ id: 'quote', intervalMs: 100, run, runImmediately: true });

    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledOnce();

    await vi.advanceTimersByTimeAsync(500);
    expect(run).toHaveBeenCalledOnce();

    resolveRun?.();
    await vi.runOnlyPendingTimersAsync();
    await vi.advanceTimersByTimeAsync(100);
    expect(run).toHaveBeenCalledTimes(2);

    scheduler.dispose();
  });

  it('coalesces explicit runNow calls into one immediate rerun after an in-flight task', async () => {
    const scheduler = new GlobalRefreshScheduler();
    const resolvers: Array<() => void> = [];
    const run = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolvers.push(resolve);
        }),
    );
    const handle = scheduler.register({
      id: 'quote',
      intervalMs: 6_666,
      run,
      runImmediately: true,
    });

    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledOnce();

    handle.runNow();
    handle.runNow();
    expect(run).toHaveBeenCalledOnce();

    resolvers[0]?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(6_665);
    expect(run).toHaveBeenCalledTimes(2);

    resolvers[1]?.();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(6_666);
    expect(run).toHaveBeenCalledTimes(3);

    scheduler.dispose();
  });

  it('drops a queued runNow when the task is unregistered before the in-flight run settles', async () => {
    const scheduler = new GlobalRefreshScheduler();
    let resolveRun: (() => void) | undefined;
    const run = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveRun = resolve;
        }),
    );
    const handle = scheduler.register({
      id: 'quote',
      intervalMs: 6_666,
      run,
      runImmediately: true,
    });

    await vi.advanceTimersByTimeAsync(0);
    handle.runNow();
    handle.unregister();
    resolveRun?.();
    await vi.advanceTimersByTimeAsync(0);

    expect(run).toHaveBeenCalledOnce();
    scheduler.dispose();
  });

  it('resets scheduling when dependency key changes', async () => {
    const scheduler = new GlobalRefreshScheduler();
    let token = 'A';
    const run = vi.fn();
    const handle = scheduler.register({
      id: 'price',
      intervalMs: 1_000,
      run,
      dependencyKey: () => token,
      runImmediately: false,
    });

    await vi.advanceTimersByTimeAsync(500);
    token = 'B';
    handle.update({
      id: 'price',
      intervalMs: 1_000,
      run,
      dependencyKey: () => token,
      runImmediately: true,
    });

    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledOnce();

    scheduler.dispose();
  });

  it('pauses visible-only tasks while the page is hidden and resumes on visibilitychange', async () => {
    const scheduler = new GlobalRefreshScheduler();
    const run = vi.fn();
    scheduler.register({ id: 'visible-quote', intervalMs: 100, run, visibleOnly: true });

    setDocumentHidden(true);
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(500);
    expect(run).not.toHaveBeenCalled();

    setDocumentHidden(false);
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledOnce();

    scheduler.dispose();
  });

  it('unregisters tasks and cancels future runs', async () => {
    const scheduler = new GlobalRefreshScheduler();
    const run = vi.fn();
    const handle = scheduler.register({ id: 'balance', intervalMs: 100, run });

    handle.unregister();
    await vi.advanceTimersByTimeAsync(500);
    expect(run).not.toHaveBeenCalled();

    scheduler.dispose();
  });

  it('runs a task immediately when runNow is called', () => {
    const scheduler = new GlobalRefreshScheduler();
    const run = vi.fn();
    const handle = scheduler.register({ id: 'post-tx-refresh', intervalMs: 60_000, run });

    handle.runNow();

    expect(run).toHaveBeenCalledOnce();
    scheduler.dispose();
  });

  it('logs timer task lifecycle when timer scope is enabled', async () => {
    localStorage.setItem('w.debugScopes', 'timer');
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    const scheduler = new GlobalRefreshScheduler();
    const run = vi.fn();

    scheduler.register({ id: 'swap-refresh:test', intervalMs: 100, run });

    await vi.advanceTimersByTimeAsync(100);

    expect(debug).toHaveBeenCalledWith(
      '[w-debug:timer]',
      'task:register',
      expect.objectContaining({ id: 'swap-refresh:test', intervalMs: 100 }),
    );
    expect(debug).toHaveBeenCalledWith(
      '[w-debug:timer]',
      'task:run:start',
      expect.objectContaining({ id: 'swap-refresh:test' }),
    );
    expect(debug).toHaveBeenCalledWith(
      '[w-debug:timer]',
      'task:run:end',
      expect.objectContaining({ id: 'swap-refresh:test', status: 'fulfilled' }),
    );

    scheduler.dispose();
    debug.mockRestore();
  });
});

describe('requestRefreshIdleCallback', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
  });

  afterEach(() => {
    localStorage.clear();
    vi.useRealTimers();
  });

  it('falls back to timeout when requestIdleCallback is unavailable', async () => {
    const callback = vi.fn();
    const restore = window.requestIdleCallback;
    Object.defineProperty(window, 'requestIdleCallback', { configurable: true, value: undefined });

    const cancel = requestRefreshIdleCallback(callback, 250);
    await vi.advanceTimersByTimeAsync(249);
    expect(callback).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(callback).toHaveBeenCalledOnce();
    cancel();
    Object.defineProperty(window, 'requestIdleCallback', { configurable: true, value: restore });
  });

  it('logs idle fallback scheduling when timer scope is enabled', async () => {
    localStorage.setItem('w.debugScopes', 'timer');
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    const callback = vi.fn();
    const restore = window.requestIdleCallback;
    Object.defineProperty(window, 'requestIdleCallback', { configurable: true, value: undefined });

    const cancel = requestRefreshIdleCallback(callback, 250, 100, 'selection-orchestrator');
    await vi.advanceTimersByTimeAsync(100);

    expect(callback).toHaveBeenCalledOnce();
    expect(debug).toHaveBeenCalledWith(
      '[w-debug:timer]',
      'idle:scheduled',
      expect.objectContaining({ label: 'selection-orchestrator', mode: 'timeout-fallback' }),
    );
    expect(debug).toHaveBeenCalledWith(
      '[w-debug:timer]',
      'idle:run',
      expect.objectContaining({ label: 'selection-orchestrator', mode: 'timeout-fallback' }),
    );

    cancel();
    Object.defineProperty(window, 'requestIdleCallback', { configurable: true, value: restore });
    debug.mockRestore();
  });
});

describe('requestDelayedRefreshIdleCallback', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
  });

  afterEach(() => {
    localStorage.clear();
    vi.useRealTimers();
  });

  it('waits for min delay even when idle fires first', async () => {
    const callback = vi.fn();
    const restoreIdle = window.requestIdleCallback;
    const restoreCancel = window.cancelIdleCallback;
    Object.defineProperty(window, 'requestIdleCallback', {
      configurable: true,
      value: (cb: IdleRequestCallback) => {
        window.setTimeout(() => cb({ didTimeout: false, timeRemaining: () => 50 }), 0);
        return 1;
      },
    });
    Object.defineProperty(window, 'cancelIdleCallback', { configurable: true, value: vi.fn() });

    const cancel = requestDelayedRefreshIdleCallback(callback, 1_500, 1_000, 800, 'selection-orchestrator');

    await vi.advanceTimersByTimeAsync(1);
    expect(callback).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(798);
    expect(callback).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(callback).toHaveBeenCalledOnce();

    cancel();
    Object.defineProperty(window, 'requestIdleCallback', { configurable: true, value: restoreIdle });
    Object.defineProperty(window, 'cancelIdleCallback', { configurable: true, value: restoreCancel });
  });

  it('waits for idle even when min delay fires first', async () => {
    const callback = vi.fn();
    const restore = window.requestIdleCallback;
    let idleCallback: IdleRequestCallback | undefined;
    Object.defineProperty(window, 'requestIdleCallback', {
      configurable: true,
      value: (cb: IdleRequestCallback) => {
        idleCallback = cb;
        return 1;
      },
    });

    const cancel = requestDelayedRefreshIdleCallback(callback, 1_500, 1_000, 800, 'selection-orchestrator');

    await vi.advanceTimersByTimeAsync(800);
    expect(callback).not.toHaveBeenCalled();
    idleCallback?.({ didTimeout: false, timeRemaining: () => 50 });
    expect(callback).toHaveBeenCalledOnce();

    cancel();
    Object.defineProperty(window, 'requestIdleCallback', { configurable: true, value: restore });
  });

  it('cancels both idle and delay handles', async () => {
    const callback = vi.fn();
    const cancelIdle = vi.fn();
    const restoreIdle = window.requestIdleCallback;
    const restoreCancel = window.cancelIdleCallback;
    Object.defineProperty(window, 'requestIdleCallback', {
      configurable: true,
      value: (cb: IdleRequestCallback) => {
        window.setTimeout(() => cb({ didTimeout: false, timeRemaining: () => 50 }), 0);
        return 7;
      },
    });
    Object.defineProperty(window, 'cancelIdleCallback', { configurable: true, value: cancelIdle });

    const cancel = requestDelayedRefreshIdleCallback(callback, 1_500, 1_000, 800, 'selection-orchestrator');
    cancel();
    await vi.advanceTimersByTimeAsync(1_000);

    expect(callback).not.toHaveBeenCalled();
    expect(cancelIdle).toHaveBeenCalledWith(7);

    Object.defineProperty(window, 'requestIdleCallback', { configurable: true, value: restoreIdle });
    Object.defineProperty(window, 'cancelIdleCallback', { configurable: true, value: restoreCancel });
  });
});
