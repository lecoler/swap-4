import { logDevEvent } from '../debug/dev-event-log';

export interface RefreshTask {
  id: string;
  intervalMs: number;
  run: () => Promise<void> | void;
  enabled?: () => boolean;
  dependencyKey?: () => string;
  visibleOnly?: boolean;
  runImmediately?: boolean;
  skipIfInFlight?: boolean;
}

export interface RefreshTaskHandle {
  update(task: RefreshTask): void;
  unregister(): void;
  runNow(): void;
}

interface RefreshTaskEntry {
  id: string;
  task: RefreshTask;
  nextRunAt: number;
  dependencyKey: string;
  inFlight: boolean;
  pendingRunNow: boolean;
}

function currentTime(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
}

function isPageVisible(): boolean {
  if (typeof document === 'undefined') return true;
  return !document.hidden && document.visibilityState !== 'hidden';
}

function readDependencyKey(task: RefreshTask): string {
  return task.dependencyKey?.() ?? '';
}

function shouldSkipInFlight(task: RefreshTask): boolean {
  return task.skipIfInFlight !== false;
}

function roundDelay(ms: number): number {
  return Math.max(0, Math.round(ms));
}

export class GlobalRefreshScheduler {
  private readonly tasks = new Map<string, RefreshTaskEntry>();
  private timer: number | undefined;
  private readonly onVisibilityChange = (): void => {
    const now = currentTime();
    if (__DEV_EVENT_LOG__) {
      logDevEvent('timer', 'visibility:change', () => ({
        visible: isPageVisible(),
        taskCount: this.tasks.size,
      }));
    }
    for (const entry of this.tasks.values()) {
      if (entry.task.visibleOnly && isPageVisible()) {
        entry.nextRunAt = now;
      }
    }
    this.scheduleNext();
  };

  constructor() {
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.onVisibilityChange);
    }
  }

  register(task: RefreshTask): RefreshTaskHandle {
    const now = currentTime();
    const entry: RefreshTaskEntry = {
      id: task.id,
      task,
      nextRunAt: task.runImmediately ? now : now + task.intervalMs,
      dependencyKey: readDependencyKey(task),
      inFlight: false,
      pendingRunNow: false,
    };
    this.tasks.set(task.id, entry);
    if (__DEV_EVENT_LOG__) {
      logDevEvent('timer', 'task:register', () => ({
        id: task.id,
        intervalMs: task.intervalMs,
        runImmediately: Boolean(task.runImmediately),
        visibleOnly: Boolean(task.visibleOnly),
        skipIfInFlight: shouldSkipInFlight(task),
        dependencyKey: entry.dependencyKey,
        nextRunInMs: roundDelay(entry.nextRunAt - now),
      }));
    }
    this.scheduleNext();

    return {
      update: (nextTask) => this.update(task.id, nextTask),
      unregister: () => this.unregister(task.id),
      runNow: () => this.runEntryNow(task.id),
    };
  }

  dispose(): void {
    this.clearTasks();
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.onVisibilityChange);
    }
  }

  clearTasks(): void {
    if (this.timer !== undefined) {
      window.clearTimeout(this.timer);
      this.timer = undefined;
    }
    // 测试或全局重置时只清空业务任务，不移除 visibility 监听，避免 singleton 后续不可用。
    if (__DEV_EVENT_LOG__) {
      logDevEvent('timer', 'tasks:clear', () => ({
        taskCount: this.tasks.size,
      }));
    }
    this.tasks.clear();
  }

  private update(id: string, task: RefreshTask): void {
    const existing = this.tasks.get(id);
    if (!existing) return;
    const nextDependencyKey = readDependencyKey(task);
    const dependencyChanged = nextDependencyKey !== existing.dependencyKey;
    existing.task = task;
    existing.dependencyKey = nextDependencyKey;
    if (dependencyChanged) {
      // token、账户、方向等依赖变化时重新排期；需要即时反馈的任务会立刻运行。
      existing.nextRunAt = task.runImmediately ? currentTime() : currentTime() + task.intervalMs;
    }
    if (__DEV_EVENT_LOG__) {
      logDevEvent('timer', 'task:update', () => ({
        id,
        intervalMs: task.intervalMs,
        runImmediately: Boolean(task.runImmediately),
        visibleOnly: Boolean(task.visibleOnly),
        skipIfInFlight: shouldSkipInFlight(task),
        dependencyChanged,
        dependencyKey: existing.dependencyKey,
        nextRunInMs: roundDelay(existing.nextRunAt - currentTime()),
      }));
    }
    this.scheduleNext();
  }

  private unregister(id: string): void {
    const existed = this.tasks.delete(id);
    if (__DEV_EVENT_LOG__) {
      logDevEvent('timer', 'task:unregister', () => ({
        id,
        existed,
        taskCount: this.tasks.size,
      }));
    }
    this.scheduleNext();
  }

  private runEntryNow(id: string): void {
    const entry = this.tasks.get(id);
    if (!entry) return;
    if (entry.inFlight && shouldSkipInFlight(entry.task)) {
      // 明确的用户/业务刷新不能被慢请求吞掉；同一 in-flight 窗口只保留一次最新补跑。
      entry.pendingRunNow = true;
      if (__DEV_EVENT_LOG__) {
        logDevEvent('timer', 'task:runNow:queued', () => ({
          id,
        }));
      }
      return;
    }
    if (__DEV_EVENT_LOG__) {
      logDevEvent('timer', 'task:runNow', () => ({
        id,
      }));
    }
    // 手动刷新通常来自交易提交、receipt 到达等明确事件，直接执行能避免再留下一个 0ms timer。
    this.runDueEntry(entry, currentTime());
    this.scheduleNext();
  }

  private scheduleNext(): void {
    if (this.timer !== undefined) {
      window.clearTimeout(this.timer);
      this.timer = undefined;
    }
    const now = currentTime();
    let nearest: number | undefined;
    for (const entry of this.tasks.values()) {
      if (entry.task.visibleOnly && !isPageVisible()) continue;
      if (entry.task.enabled && !entry.task.enabled()) continue;
      nearest = nearest === undefined ? entry.nextRunAt : Math.min(nearest, entry.nextRunAt);
    }
    if (nearest === undefined) {
      if (__DEV_EVENT_LOG__) {
        logDevEvent('timer', 'schedule:idle', () => ({
          taskCount: this.tasks.size,
        }));
      }
      return;
    }
    const delayMs = Math.max(0, nearest - now);
    if (__DEV_EVENT_LOG__) {
      logDevEvent('timer', 'schedule:next', () => ({
        delayMs: roundDelay(delayMs),
        taskCount: this.tasks.size,
      }));
    }
    this.timer = window.setTimeout(() => this.tick(), delayMs);
  }

  private tick(): void {
    this.timer = undefined;
    const now = currentTime();
    const dueTaskIds = Array.from(this.tasks.values())
      .filter((entry) => entry.nextRunAt <= now)
      .map((entry) => entry.task.id);
    if (__DEV_EVENT_LOG__) {
      logDevEvent('timer', 'tick', () => ({
        dueTaskIds,
        taskCount: this.tasks.size,
      }));
    }
    for (const entry of this.tasks.values()) {
      if (entry.nextRunAt > now) continue;
      this.runDueEntry(entry, now);
    }
    this.scheduleNext();
  }

  private runDueEntry(entry: RefreshTaskEntry, now: number): void {
    const task = entry.task;
    if (task.enabled && !task.enabled()) {
      entry.nextRunAt = now + task.intervalMs;
      if (__DEV_EVENT_LOG__) {
        logDevEvent('timer', 'task:skip', () => ({
          id: task.id,
          reason: 'disabled',
          nextRunInMs: task.intervalMs,
        }));
      }
      return;
    }
    if (task.visibleOnly && !isPageVisible()) {
      if (__DEV_EVENT_LOG__) {
        logDevEvent('timer', 'task:skip', () => ({
          id: task.id,
          reason: 'hidden',
        }));
      }
      return;
    }
    if (entry.inFlight && shouldSkipInFlight(task)) {
      // 慢 RPC 未完成时跳过本轮，防止同一任务堆积多次链上请求。
      entry.nextRunAt = now + task.intervalMs;
      if (__DEV_EVENT_LOG__) {
        logDevEvent('timer', 'task:skip', () => ({
          id: task.id,
          reason: 'in-flight',
          nextRunInMs: task.intervalMs,
        }));
      }
      return;
    }

    const startedAt = currentTime();
    if (__DEV_EVENT_LOG__) {
      logDevEvent('timer', 'task:run:start', () => ({
        id: task.id,
        intervalMs: task.intervalMs,
        dependencyKey: entry.dependencyKey,
      }));
    }
    try {
      const result = task.run();
      entry.nextRunAt = now + task.intervalMs;
      if (result && typeof result.then === 'function') {
        entry.inFlight = true;
        void result.then(
          () => {
            if (__DEV_EVENT_LOG__) {
              logDevEvent('timer', 'task:run:end', () => ({
                id: task.id,
                status: 'fulfilled',
                durationMs: roundDelay(currentTime() - startedAt),
                nextRunInMs: task.intervalMs,
              }));
            }
          },
          (error) => {
            if (__DEV_EVENT_LOG__) {
              logDevEvent('timer', 'task:run:end', () => ({
                id: task.id,
                status: 'rejected',
                durationMs: roundDelay(currentTime() - startedAt),
                nextRunInMs: task.intervalMs,
                error: error instanceof Error ? error.message : String(error),
              }));
            }
          },
        ).finally(() => {
          if (this.tasks.get(entry.id) !== entry) return;
          entry.inFlight = false;
          if (entry.pendingRunNow) {
            entry.pendingRunNow = false;
            const rerunAt = currentTime();
            entry.nextRunAt = rerunAt;
            if (__DEV_EVENT_LOG__) {
              logDevEvent('timer', 'task:runNow:dequeued', () => ({
                id: entry.id,
              }));
            }
            this.runDueEntry(entry, rerunAt);
          } else {
            entry.nextRunAt = currentTime() + entry.task.intervalMs;
          }
          this.scheduleNext();
        });
      } else if (__DEV_EVENT_LOG__) {
        logDevEvent('timer', 'task:run:end', () => ({
          id: task.id,
          status: 'fulfilled',
          durationMs: roundDelay(currentTime() - startedAt),
          nextRunInMs: task.intervalMs,
        }));
      }
    } catch (error) {
      entry.nextRunAt = now + task.intervalMs;
      if (__DEV_EVENT_LOG__) {
        logDevEvent('timer', 'task:run:end', () => ({
          id: task.id,
          status: 'thrown',
          durationMs: roundDelay(currentTime() - startedAt),
          nextRunInMs: task.intervalMs,
          error: error instanceof Error ? error.message : String(error),
        }));
      }
    }
  }
}

export const globalRefreshScheduler = new GlobalRefreshScheduler();

export function requestRefreshIdleCallback(
  callback: () => void,
  timeoutMs: number,
  fallbackDelayMs = timeoutMs,
  label = 'idle',
): () => void {
  if (typeof window.requestIdleCallback === 'function') {
    if (__DEV_EVENT_LOG__) {
      logDevEvent('timer', 'idle:scheduled', () => ({
        label,
        mode: 'requestIdleCallback',
        timeoutMs,
      }));
    }
    const handle = window.requestIdleCallback(() => {
      if (__DEV_EVENT_LOG__) {
        logDevEvent('timer', 'idle:run', () => ({ label, mode: 'requestIdleCallback' }));
      }
      callback();
    }, { timeout: timeoutMs });
    return () => {
      if (__DEV_EVENT_LOG__) {
        logDevEvent('timer', 'idle:cancel', () => ({ label, mode: 'requestIdleCallback' }));
      }
      window.cancelIdleCallback?.(handle);
    };
  }
  if (__DEV_EVENT_LOG__) {
    logDevEvent('timer', 'idle:scheduled', () => ({
      label,
      mode: 'timeout-fallback',
      timeoutMs,
      fallbackDelayMs,
    }));
  }
  const handle = window.setTimeout(() => {
    if (__DEV_EVENT_LOG__) {
      logDevEvent('timer', 'idle:run', () => ({ label, mode: 'timeout-fallback' }));
    }
    callback();
  }, fallbackDelayMs);
  return () => {
    if (__DEV_EVENT_LOG__) {
      logDevEvent('timer', 'idle:cancel', () => ({ label, mode: 'timeout-fallback' }));
    }
    window.clearTimeout(handle);
  };
}

export function requestDelayedRefreshIdleCallback(
  callback: () => void,
  timeoutMs: number,
  fallbackDelayMs = timeoutMs,
  minDelayMs = 0,
  label = 'idle',
): () => void {
  let cancelled = false;
  let idleReady = false;
  let delayReady = minDelayMs <= 0;
  let idleHandle: number | undefined;
  let timeoutFallbackHandle: number | undefined;
  let delayHandle: number | undefined;

  const runIfReady = () => {
    if (cancelled || !idleReady || !delayReady) return;
    cancelled = true;
    if (__DEV_EVENT_LOG__) {
      logDevEvent('timer', 'idle:delayed-run', () => ({ label, timeoutMs, fallbackDelayMs, minDelayMs }));
    }
    callback();
  };

  if (__DEV_EVENT_LOG__) {
    logDevEvent('timer', 'idle:delayed-scheduled', () => ({ label, timeoutMs, fallbackDelayMs, minDelayMs }));
  }

  const markIdleReady = (mode: 'requestIdleCallback' | 'timeout-fallback') => {
    if (cancelled) return;
    idleReady = true;
    if (__DEV_EVENT_LOG__) {
      logDevEvent('timer', 'idle:delayed-ready', () => ({ label, reason: 'idle', mode }));
    }
    runIfReady();
  };

  if (typeof window.requestIdleCallback === 'function') {
    idleHandle = window.requestIdleCallback(() => markIdleReady('requestIdleCallback'), { timeout: timeoutMs });
  } else {
    timeoutFallbackHandle = window.setTimeout(() => markIdleReady('timeout-fallback'), fallbackDelayMs);
  }

  if (delayReady) {
    if (__DEV_EVENT_LOG__) {
      logDevEvent('timer', 'idle:delayed-ready', () => ({ label, reason: 'min-delay', minDelayMs }));
    }
  } else {
    delayHandle = window.setTimeout(() => {
      if (cancelled) return;
      delayReady = true;
      if (__DEV_EVENT_LOG__) {
        logDevEvent('timer', 'idle:delayed-ready', () => ({ label, reason: 'min-delay', minDelayMs }));
      }
      runIfReady();
    }, minDelayMs);
  }

  runIfReady();

  return () => {
    if (cancelled) return;
    cancelled = true;
    if (idleHandle !== undefined) window.cancelIdleCallback?.(idleHandle);
    if (timeoutFallbackHandle !== undefined) window.clearTimeout(timeoutFallbackHandle);
    if (delayHandle !== undefined) window.clearTimeout(delayHandle);
    if (__DEV_EVENT_LOG__) {
      logDevEvent('timer', 'idle:delayed-cancel', () => ({ label, timeoutMs, fallbackDelayMs, minDelayMs }));
    }
  };
}
