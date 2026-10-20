import { AsyncLocalStorage } from 'node:async_hooks';

/** A queued pool read can be promoted without creating a second RPC. */
export class WorkPriority {
  private listeners = new Set<() => void>();
  constructor(public urgent = false) {}
  promote() {
    if (this.urgent) return;
    this.urgent = true;
    for (const listener of this.listeners) listener();
  }
  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }
}
export const rpcPriority = new AsyncLocalStorage<WorkPriority>();
interface Job {
  deadline: number;
  priority: WorkPriority;
  start(): void;
  reject(error: Error): void;
}
interface Queue { running: number; background: number; jobs: Job[] }
export interface WorkLimit { concurrent: number; background: number; queued: number }
const limits = (scope: string): WorkLimit => scope.startsWith('rpc:')
  ? { concurrent: 4, background: 3, queued: 256 }
  : { concurrent: scope === 'geckoterminal' ? 2 : 4, background: 4, queued: 256 };

/** Shared jobs survive a subscriber leaving. Register before acquiring capacity. */
export class SharedWork {
  private active = new Map<string, Promise<unknown>>();
  private cooldown = new Map<string, number>();
  private queues = new Map<string, Queue>();
  constructor(private limit: (scope: string) => WorkLimit = limits) {}
  run<T>(key: string, run: () => Promise<T>): Promise<T> {
    const previous = this.active.get(key);
    if (previous) return previous as Promise<T>;
    const value = Promise.resolve().then(run).finally(() => this.active.delete(key));
    this.active.set(key, value);
    return value;
  }
  rateLimited(scope: string, retryAfter?: string) {
    const seconds = Number(retryAfter), date = Date.parse(retryAfter ?? '');
    const until = Number.isFinite(seconds) ? Date.now() + Math.max(1, seconds) * 1000
      : Number.isFinite(date) ? Math.max(Date.now() + 1000, date) : Date.now() + 5000;
    this.cooldown.set(scope, Math.max(this.cooldown.get(scope) ?? 0, until));
    this.pump(scope);
  }
  quota<T>(scope: string, deadline: number, run: (signal: AbortSignal) => Promise<T>,
    priority = new WorkPriority()): Promise<T> {
    if ((this.cooldown.get(scope) ?? 0) > Date.now()) return Promise.reject(Error('SOURCE_COOLDOWN'));
    if (Date.now() >= deadline) return Promise.reject(Error('SOURCE_TIMEOUT'));
    let queue = this.queues.get(scope);
    if (!queue) { queue = { running: 0, background: 0, jobs: [] }; this.queues.set(scope, queue); }
    if (queue.jobs.length >= this.limit(scope).queued) return Promise.reject(Error('SOURCE_QUEUE_FULL'));
    const q = queue;
    return new Promise<T>((resolve, reject) => {
      const controller = new AbortController();
      let started = false;
      const cleanup = () => { clearTimeout(timer); unsubscribe(); };
      const job: Job = {
        deadline, priority,
        reject: error => { cleanup(); reject(error); },
        start: () => {
          started = true; unsubscribe();
          const background = !priority.urgent;
          q.running++; if (background) q.background++;
          // Capacity is retained until the underlying call actually stops.
          void Promise.resolve().then(() => run(controller.signal)).then(resolve, error => {
            let e = error as { status?: number; retryAfter?: string; headers?: Headers; cause?: unknown };
            for (let i = 0; i < 8 && e?.status === undefined && e?.cause; i++) e = e.cause as typeof e;
            if (e?.status === 429) this.rateLimited(scope, e.retryAfter ?? e.headers?.get('retry-after') ?? undefined);
            else if (!controller.signal.aborted) this.cooldown.set(scope, Math.max(this.cooldown.get(scope) ?? 0, Date.now() + 3000));
            reject(error);
          }).finally(() => {
            cleanup(); q.running--; if (background) q.background--;
            this.pump(scope);
          });
        },
      };
      const unsubscribe = priority.subscribe(() => this.pump(scope));
      const timer = setTimeout(() => {
        controller.abort();
        if (!started) q.jobs = q.jobs.filter(item => item !== job);
        job.reject(Error('SOURCE_TIMEOUT'));
        this.pump(scope);
      }, deadline - Date.now());
      q.jobs.push(job);
      this.pump(scope);
    });
  }
  private pump(scope: string) {
    const q = this.queues.get(scope);
    if (!q) return;
    const now = Date.now();
    q.jobs = q.jobs.filter(job => {
      const error = (this.cooldown.get(scope) ?? 0) > now ? 'SOURCE_COOLDOWN'
        : job.deadline <= now ? 'SOURCE_TIMEOUT' : undefined;
      if (error) job.reject(Error(error));
      return !error;
    });
    const limit = this.limit(scope);
    while (q.running < limit.concurrent && q.jobs.length) {
      let urgent = q.jobs.findIndex(job => job.priority.urgent);
      if (urgent < 0 && q.background >= limit.background) break;
      // Keep supplements making progress under a continuous first-result load.
      if(limit.background<limit.concurrent&&q.running>0&&!q.background){
        const background=q.jobs.findIndex(job=>!job.priority.urgent);
        if(background>=0)urgent=background;
      }
      q.jobs.splice(urgent < 0 ? 0 : urgent, 1)[0].start();
    }
    if (!q.running && !q.jobs.length) this.queues.delete(scope);
  }
}
