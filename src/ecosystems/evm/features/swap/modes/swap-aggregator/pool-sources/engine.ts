import { mergePools, pair, version, requestKey } from './identity';
import { defer } from './compat';
import { currencyPaths, sourceScope } from './scope';
import { runProvider, SourceHttp } from './providers';
import type { PoolSourceEvent, PoolSourceRequest, SourceId, SourcePool, SourceProfile, SourceState, Stage } from './types';
import type { Address } from 'viem';

const BASE: SourceId[] = ['dexscreener', 'geckoterminal', 'goplus', 'rhpools', 'directory'];
const state = (source: SourceId): SourceState => ({ source, status: 'pending', pages: 0, pools: 0, coverage: 'unknown' });
type Listener = { request: PoolSourceRequest & { type: Stage }; callback: (e: PoolSourceEvent) => void };
interface Child { pools: SourcePool[]; state: SourceState; done: boolean; controller: AbortController }
interface Collection {
  id: number; key: string; profile: SourceProfile; request: PoolSourceRequest; started: number;
  controller: AbortController; listeners: Set<Listener>; pools: Map<SourceId, SourcePool[]>;
  states: Map<SourceId, SourceState>; children: Map<string, Child>; done: boolean; lightDue: boolean;
  directoryPairs: string[];
  timer?: ReturnType<typeof setTimeout>; deadline?: ReturnType<typeof setTimeout>;
}
const childKey = (r: PoolSourceRequest) => JSON.stringify(r.quoteContext ?? null);
export class PoolSourceEngine {
  private collections = new Map<string, Collection>();
  private sequence = 0;
  constructor(private readonly http = new SourceHttp()) {}
  subscribe(request: PoolSourceRequest & { type: Stage }, profile: SourceProfile, callback: Listener['callback']) {
    if (request.chainId !== profile.chainId) throw new Error('UNSUPPORTED_CHAIN');
    const key = JSON.stringify([profile, request.chainId, request.tokenIn.toLowerCase(), request.tokenOut.toLowerCase(), request.marketContext]);
    let collection = this.collections.get(key);
    if (!collection || collection.controller.signal.aborted || collection.done && Date.now() - collection.started >= profile.cacheMs) {
      const created: Collection = { id: ++this.sequence, key, request, profile, started: Date.now(), controller: new AbortController(),
        listeners: new Set(), pools: new Map(), states: new Map(BASE.map(source => [source, state(source)])), children: new Map(), done: false, lightDue: false, directoryPairs: [] };
      collection = created;this.collections.set(key, created);
      created.timer = setTimeout(() => { created.lightDue = true;this.publish(created); }, profile.lightMs);
      created.deadline = setTimeout(() => created.controller.abort(), profile.timeoutMs);
      defer(() => { void this.start(created); });
      while (this.collections.size > 48) {
        const idle = [...this.collections].find(([, c]) => c.listeners.size === 0 && c !== created);if (!idle) break;this.collections.delete(idle[0]);
      }
    }
    const c = collection, listener = { request, callback };c.listeners.add(listener);
    defer(() => { this.startChild(c, request);this.publish(c); });
    return () => {
      c.listeners.delete(listener);
      // A same-pair amount change can attach its new listener before cancelling the old one.
      this.releaseIdle(c);
    };
  }
  private async start(c: Collection) {
    const nonDirectory = BASE.filter(source => source !== 'directory').map(source => runProvider(source, {
      request: c.request, profile: c.profile, signal: c.controller.signal, http: this.http,
      allPools: () => mergePools([...c.pools.values()]),
      update: (pools, status) => { c.pools.set(source, pools);c.states.set(source, status);this.publish(c); },
    }));
    const directory = runProvider('directory', {
      request: c.request, profile: c.profile, signal: c.controller.signal, http: this.http,
      waitForEvidence: () => Promise.allSettled(nonDirectory).then(() => undefined),
      allPools: () => mergePools([...c.pools.values()]),
      update: (pools, status, covered) => { c.pools.set('directory', pools);c.states.set('directory', status);
        if (covered) c.directoryPairs = covered;this.publish(c); },
    });
    await Promise.allSettled([...nonDirectory, directory]);c.done = true;c.lightDue = true;this.publish(c);this.clearTimers(c);
  }
  private startChild(c: Collection, request: PoolSourceRequest) {
    const key = childKey(request);if (c.children.has(key)) return;
    const child: Child = { pools: [], state: state('transit'), done: false, controller: new AbortController() };c.children.set(key, child);
    if (Date.now() - c.started >= c.profile.timeoutMs) { child.state.status = 'skipped';child.done = true;return; }
    const abort = () => child.controller.abort();c.controller.signal.addEventListener('abort', abort);
    const deadline = setTimeout(abort, Math.max(0, c.profile.timeoutMs - (Date.now() - c.started)));
    if (c.controller.signal.aborted) abort();
    void runProvider('transit', { request, profile: c.profile, signal: child.controller.signal, http: this.http,
      allPools: () => mergePools([...c.pools.values()]),
      update: (pools, status) => { child.pools = pools;child.state = status;this.publish(c); },
    }).finally(() => { clearTimeout(deadline);c.controller.signal.removeEventListener('abort', abort);
      child.done = true;this.publish(c);this.clearTimers(c); });
  }
  private releaseIdle(c: Collection) {
    setTimeout(() => {
      const needed = new Set([...c.listeners].map(l => childKey(l.request)));
      for (const [key, child] of c.children) if (!needed.has(key) && !child.done) { child.controller.abort();c.children.delete(key); }
      if (!c.listeners.size && !c.done) {
        c.controller.abort();if (this.collections.get(c.key) === c) this.collections.delete(c.key);
      }
    }, 0);
  }
  private clearTimers(c: Collection) {
    if (c.done && [...c.children.values()].every(child => child.done)) { clearTimeout(c.timer);clearTimeout(c.deadline); }
  }
  private publish(c: Collection) {
    for (const listener of [...c.listeners]) {
      const child = c.children.get(childKey(listener.request));if (!child) continue;
      const all = mergePools([...c.pools.values(), child.pools]);
      const scope = sourceScope(listener.request, c.profile);
      const pools = all.filter(p => p.token0 && p.token1 && !scope.blocked.has(p.token0) && !scope.blocked.has(p.token1));
      const known = pools.filter(p => p.protocol === 2 ? !!p.key : p.protocol !== undefined);
      const normal = (a: Address) => (a.toLowerCase() === '0x0000000000000000000000000000000000000000' ? c.profile.wrappedNative : a).toLowerCase() as Address;
      const edges = new Set(known.map(p => pair(normal(p.token0!), normal(p.token1!))));
      const connected = currencyPaths(listener.request, c.profile, pools).some(path => path.length === 1 || path.slice(1).some((b, i) => edges.has(pair(path[i], b)))
        && path.slice(1).every((b, i) => edges.has(pair(path[i], b)) || scope.common.has(path[i]) || scope.common.has(b)));
      const settled = c.done && child.done;
      if (listener.request.type === 'full' ? !settled : !connected && !c.lightDue && !settled) continue;
      const states = [...c.states.values(), child.state].map(s => ({ ...s }));
      const failed = states.some(s => s.status === 'error'), available = states.some(s => s.status === 'ready');
      const event: PoolSourceEvent = { type: listener.request.type, chainId: c.profile.chainId, requestKey: requestKey(listener.request), collectionId: c.id,
        status: all.length ? 'ready' : failed && !available ? 'error' : 'empty', dispatchReason: settled ? 'settled' : connected ? 'connected' : 'deadline',
        pools, unresolved: all.filter(p => !p.token0 || !p.token1 || p.protocol === undefined || p.protocol === 2 && !p.key),
        candidateVersion: version(all), settled, coverage: failed || !settled ? 'partial' : 'unknown', sources: states,
        directoryPairs: [...c.directoryPairs] };
      c.listeners.delete(listener);
      try { listener.callback(event); } catch { /* A consumer cannot interrupt the other subscriptions. */ }
      this.releaseIdle(c);
    }
  }
  dispose() { for (const c of this.collections.values()) { c.controller.abort();clearTimeout(c.timer);clearTimeout(c.deadline); }this.collections.clear(); }
}
