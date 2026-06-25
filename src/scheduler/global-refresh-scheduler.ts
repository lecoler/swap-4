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
  task: RefreshTask;
  nextRunAt: number;
  dependencyKey: string;
  inFlight: boolean;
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

export class GlobalRefreshScheduler {
  private readonly tasks = new Map<string, RefreshTaskEntry>();
  private timer: number | undefined;
  private readonly onVisibilityChange = (): void => {
    const now = currentTime();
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
      task,
      nextRunAt: task.runImmediately ? now : now + task.intervalMs,
      dependencyKey: readDependencyKey(task),
      inFlight: false,
    };
    this.tasks.set(task.id, entry);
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
    this.scheduleNext();
  }

  private unregister(id: string): void {
    this.tasks.delete(id);
    this.scheduleNext();
  }

  private runEntryNow(id: string): void {
    const entry = this.tasks.get(id);
    if (!entry) return;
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
    if (nearest === undefined) return;
    this.timer = window.setTimeout(() => this.tick(), Math.max(0, nearest - now));
  }

  private tick(): void {
    this.timer = undefined;
    const now = currentTime();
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
      return;
    }
    if (task.visibleOnly && !isPageVisible()) return;
    if (entry.inFlight && shouldSkipInFlight(task)) {
      // 慢 RPC 未完成时跳过本轮，防止同一任务堆积多次链上请求。
      entry.nextRunAt = now + task.intervalMs;
      return;
    }

    try {
      const result = task.run();
      entry.nextRunAt = now + task.intervalMs;
      if (result && typeof result.then === 'function') {
        entry.inFlight = true;
        result.finally(() => {
          entry.inFlight = false;
          entry.nextRunAt = currentTime() + task.intervalMs;
          this.scheduleNext();
        });
      }
    } catch {
      entry.nextRunAt = now + task.intervalMs;
    }
  }
}

export const globalRefreshScheduler = new GlobalRefreshScheduler();

export function requestRefreshIdleCallback(callback: () => void, timeoutMs: number, fallbackDelayMs = timeoutMs): () => void {
  if (typeof window.requestIdleCallback === 'function') {
    const handle = window.requestIdleCallback(callback, { timeout: timeoutMs });
    return () => window.cancelIdleCallback?.(handle);
  }
  const handle = window.setTimeout(callback, fallbackDelayMs);
  return () => window.clearTimeout(handle);
}
