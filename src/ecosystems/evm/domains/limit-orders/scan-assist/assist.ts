import { tasks, uint, type Config, type Task } from './protocol';
import { createQuoter } from './quote';

export type ScanState = 'off' | 'idle' | 'scanning' | 'backoff';

class ScanHttpError extends Error {
  constructor(readonly status: number, readonly retryMs: number) { super('SCAN_HTTP_' + status); }
}

function delay(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const cancel = () => { clearTimeout(timer); reject(signal.reason); };
    const timer = setTimeout(() => { signal.removeEventListener('abort', cancel); resolve(); }, ms);
    signal.addEventListener('abort', cancel, { once: true });
    if (signal.aborted) cancel();
  });
}

async function api(path: string, signal: AbortSignal, body?: unknown) {
  const response = await fetch('/api/v1/' + path, {
    method: body === undefined ? 'GET' : 'POST', credentials: 'omit', cache: 'no-store', redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) throw new ScanHttpError(response.status, Number(response.headers.get('Retry-After')) * 1000 || 0);
  return response.json();
}

type Lease = { task: Task; lastProbe: number; round: number };
async function scan(signal: AbortSignal, state: (s: ScanState) => void) {
  const config: Config = await api('config', signal);
  const quote = createQuoter(config);
  let leases: Lease[] = [], renewAt = 0;
  while (!signal.aborted) {
    try {
      if (Date.now() >= renewAt) {
        const ids = leases.map(({ task }) => task.taskId);
        const batch = tasks(await api('scan/tasks' + (ids.length ? '?currentTaskIds=' + ids.join(',') : ''), signal));
        leases = batch.map((task) => {
          const previous = leases.find((l) => l.task.taskId === task.taskId && l.task.revision === task.revision);
          return { task, lastProbe: previous?.lastProbe ?? 0, round: previous?.round ?? 0 };
        });
        renewAt = Date.now() + 15000;
      }
      for (const lease of leases) {
        const { task, round } = lease;
        if (signal.aborted || task.expiresAt <= Date.now() || round > 60 || Date.now() - lease.lastProbe < task.scanIntervalMs) continue;
        state('scanning');
        lease.lastProbe = Date.now();
        let observed: string | undefined;
        try {
          observed = (await quote(task, AbortSignal.any([signal, AbortSignal.timeout(22000)]))).amountOut;
        } catch { if (signal.aborted) return; }
        if (task.expiresAt <= Date.now() || signal.aborted) continue;
        const outcome = observed === undefined ? 'ERROR' : uint(observed) >= uint(task.triggerAmountOut) ? 'CANDIDATE' : 'NO_MATCH';
        await api('scan/reports', signal, { taskId: task.taskId, revision: task.revision, round, outcome, observedAmountOut: observed });
        lease.round++;
      }
      state('idle');
      await delay(1000, signal);
    } catch (error) {
      if (signal.aborted) return;
      leases = []; renewAt = 0;
      const stale = error instanceof ScanHttpError && (error.status === 409 || error.status === 410);
      state('backoff');
      await delay(stale ? 1000 : Math.max(15000, error instanceof ScanHttpError ? error.retryMs : 0) + Math.random() * 5000, signal);
    }
  }
}

export function createScanAssist(state: (s: ScanState) => void = () => {}) {
  let stopped = true, running = false, retryAt = 0;
  let controller: AbortController | undefined, timer: ReturnType<typeof setInterval> | undefined;
  const eligible = () => !stopped && !document.hidden && navigator.onLine
    && !(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
  function wake() {
    if (!eligible()) { controller?.abort(); return; }
    if (running || !navigator.locks || Date.now() < retryAt) return;
    running = true;
    controller = new AbortController();
    const { signal } = controller;
    void navigator.locks.request('mlo:anonymous-scan', { ifAvailable: true }, async (lock) => {
      if (lock && eligible() && !signal.aborted) await scan(signal, state);
    }).catch(() => {
      if (!signal.aborted) { retryAt = Date.now() + 15000; state('backoff'); }
    }).finally(() => { running = false; });
  }
  return {
    start() {
      if (!stopped) return;
      stopped = false;
      document.addEventListener('visibilitychange', wake);
      window.addEventListener('online', wake); window.addEventListener('offline', wake);
      timer = setInterval(wake, 5000); wake();
    },
    stop() {
      stopped = true; controller?.abort(); clearInterval(timer);
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('online', wake); window.removeEventListener('offline', wake);
      state('off');
    },
  };
}
