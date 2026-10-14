import type { PoolSourceEvent, PoolSourceService, SourceProfile, WorkerInput, WorkerOutput } from './types';
import { requestKey } from './identity';
import { defer } from './compat';
import type { PoolSourceEngine } from './engine';
import type { GoPlusReader } from '../../../../../domains/token-security/goplus-source';
import type { HoneypotPairsReader } from '../../../../../domains/token-security/honeypot-pairs-source';
import { getPoolSourceProfile } from './profiles';

const sharedGoPlus: GoPlusReader = async (...args) => (await import('../../../../../domains/token-security/goplus-source')).readGoPlusToken(...args);
const sharedHoneypot: HoneypotPairsReader = async (...args) => (await import('../../../../../domains/token-security/honeypot-pairs-source')).readHoneypotPairs(...args);

interface Port {
  postMessage(value: WorkerInput): void;terminate(): void;
  onmessage: ((event: MessageEvent<WorkerOutput>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  onmessageerror: ((event: MessageEvent) => void) | null;
}
export function createPoolSourceService(profile: (chainId: number) => SourceProfile | undefined = getPoolSourceProfile,
  factory: () => Port = () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }),
  loadFallback: () => Promise<PoolSourceEngine> = () => import('./engine').then((m) => new m.PoolSourceEngine(undefined, sharedGoPlus, sharedHoneypot)),
  readGoPlus: GoPlusReader = sharedGoPlus, readHoneypot: HoneypotPairsReader = sharedHoneypot): PoolSourceService {
  let worker: Port | undefined, sequence = 0, ready = false, fallback: Promise<PoolSourceEngine> | undefined;
  let startupTimer: ReturnType<typeof setTimeout> | undefined;
  const dataRequests = new Map<number, AbortController>();
  const listeners = new Map<number, { message: Extract<WorkerInput, { kind: 'subscribe' }>; callback: (e: PoolSourceEvent) => void;
    fail: () => void; cancel?: () => void; dispatched: boolean }>();
  const local = () => {
    if (!fallback) fallback = loadFallback();
    void fallback.then((engine) => {
      for (const [id, item] of listeners) {
        if (item.dispatched) continue;item.dispatched = true;
        item.cancel = engine.subscribe(item.message.request, item.message.profile, (event) => {
          if (!listeners.has(id)) return;listeners.delete(id);item.callback(event);
        });
      }
    }).catch(() => { const pending = [...listeners.values()];listeners.clear();pending.forEach((item) => item.fail()); });
  };
  const downgrade = () => {
    for (const controller of dataRequests.values()) controller.abort();dataRequests.clear();
    clearTimeout(startupTimer);worker?.terminate();worker = undefined;ready = false;
    for (const item of listeners.values()) item.dispatched = false;
    local();
  };
  const dispatch = () => {
    if (fallback) { local();return; }
    if (!ready || !worker) return;
    try { for (const item of listeners.values()) if (!item.dispatched) { item.dispatched = true;worker.postMessage(item.message); } } catch { downgrade(); }
  };
  const get = () => {
    if (worker) return worker;
    const next = factory();worker = next;
    startupTimer = setTimeout(() => { if (worker === next && !ready) downgrade(); }, 2000);
    next.onmessage = ({ data }) => {
      if (worker !== next) return;
      if (data.kind === 'ready') { ready = true;clearTimeout(startupTimer);dispatch();return; }
      if (data.kind === 'token-cancel') { dataRequests.get(data.id)?.abort();dataRequests.delete(data.id);return; }
      if (data.kind === 'token-read') {
        const controller = new AbortController();dataRequests.get(data.id)?.abort();dataRequests.set(data.id, controller);
        const respond = (message: WorkerInput) => {
          if (worker !== next || controller.signal.aborted) return;
          try { next.postMessage(message); } catch { downgrade(); }
        };
        const read = data.source === 'goplus' ? readGoPlus : readHoneypot;
        void read(data.chainId, data.token, data.maxAgeMs, controller.signal).then(
          (result) => respond({ kind: 'token-result', id: data.id, result }),
          () => respond({ kind: 'token-result', id: data.id, error: 'TOKEN_SOURCE_UNAVAILABLE' }),
        ).finally(() => { if (dataRequests.get(data.id) === controller) dataRequests.delete(data.id); });
        return;
      }
      const item = listeners.get(data.id);if (!item) return;listeners.delete(data.id);item.callback(data.event);
    };
    const failed = () => { if (worker === next) downgrade(); };
    next.onerror = failed;next.onmessageerror = failed;return next;
  };
  return { subscribe(request, callback) {
    const id = ++sequence, configured = profile(request.chainId);let cancelled = false;
    const fail = (error: string) => {
 if (!cancelled) callback({ type: request.type, chainId: request.chainId, requestKey: requestKey(request),
      collectionId: 0, status: 'error', dispatchReason: 'settled', pools: [], unresolved: [], candidateVersion: '', settled: true, coverage: 'partial',
      sources: [], error });
};
    if (!configured) defer(() => fail('UNSUPPORTED_CHAIN'));
    else {
      listeners.set(id, { message: { kind: 'subscribe', id, request, profile: configured }, dispatched: false,
        callback: (e) => { if (!cancelled) callback(e); }, fail: () => fail('WORKER_UNAVAILABLE') });
      try { if (!fallback) get();dispatch(); } catch { downgrade(); }
    }
    return () => {
 if (cancelled) return;cancelled = true;const item = listeners.get(id);listeners.delete(id);item?.cancel?.();
      if (item?.dispatched && worker) { try { worker.postMessage({ kind: 'cancel', id }); } catch { downgrade(); } }
};
  } };
}
