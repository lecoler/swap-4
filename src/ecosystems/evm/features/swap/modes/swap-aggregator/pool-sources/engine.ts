import { mergePools, mergePairs, pair, version, requestKey } from './identity';
import { defer } from './compat';
import { currencyPaths, sourceScope } from './scope';
import { runProvider, SourceHttp } from './providers';
import { createGoPlusReader, type GoPlusReader } from '../../../../../domains/token-security/goplus-source';
import { createHoneypotPairsReader, type HoneypotPairsReader } from '../../../../../domains/token-security/honeypot-pairs-source';
import type { PoolSourceEvent, PoolSourceRequest, PoolSourceSubscription, SourceId, SourcePool, SourcePair, SourceProfile, SourceState } from './types';
import type { Address } from 'viem';
import { transitSample } from './transit';

const BASE: SourceId[] = ['dexscreener', 'geckoterminal', 'goplus', 'honeypot', 'rhpools', 'subgraph', 'transit', 'pancake', 'quote3'];
const state = (source: SourceId): SourceState => ({ source, status: 'pending', pages: 0, pools: 0, coverage: 'unknown' });
type Listener = { request: PoolSourceSubscription; callback: (e: PoolSourceEvent) => void };
interface Collection {
  id: number; key: string; profile: SourceProfile; request: PoolSourceRequest; started: number;
  controller: AbortController; listeners: Set<Listener>; pools: Map<SourceId, SourcePool[]>;
  pairs: Map<SourceId, SourcePair[]>;
  states: Map<SourceId, SourceState>; done: boolean; lightDue: boolean; cancelled?: boolean;
  timer?: ReturnType<typeof setTimeout>; deadline?: ReturnType<typeof setTimeout>;
}
export class PoolSourceEngine {
  private collections = new Map<string, Collection>();
  private sequence = 0;
  constructor(private readonly http = new SourceHttp(), private readonly goPlus: GoPlusReader = createGoPlusReader(http),
    private readonly honeypot: HoneypotPairsReader = createHoneypotPairsReader(http)) {}
  subscribe(request: PoolSourceSubscription, profile: SourceProfile, callback: Listener['callback']) {
    if (request.chainId !== profile.chainId) throw new Error('UNSUPPORTED_CHAIN');
    const key = JSON.stringify([profile, request.chainId, request.tokenIn.toLowerCase(), request.tokenOut.toLowerCase(), request.marketContext, request.tokenDecimals]);
    let collection = this.collections.get(key);
    // A completed deadline snapshot remains reusable; only cancelled in-flight work is replaced.
    if (!collection || collection.cancelled || !collection.done && collection.controller.signal.aborted || collection.done && Date.now() - collection.started >= profile.cacheMs) {
      const created: Collection = { id: ++this.sequence, key, request, profile, started: Date.now(), controller: new AbortController(),
        // Reuse pool identities while sources refresh. Observation timestamps
        // remain unchanged; candidates still read live state before quoting.
        listeners: new Set(), pools: new Map(collection?.pools), pairs: new Map(collection?.pairs),
        states: new Map(BASE.map((source) => [source, state(source)])), done: false, lightDue: false };
      collection = created;this.collections.set(key, created);
      for (const c of this.collections.values()) if (c !== created) this.releaseIdle(c);
      created.timer = setTimeout(() => { created.lightDue = true;this.publish(created); }, profile.lightMs);
      created.deadline = setTimeout(() => created.controller.abort(), profile.timeoutMs);
      defer(() => { void this.start(created); });
      while (this.collections.size > 48) {
        const idle = [...this.collections].find(([, c]) => c.listeners.size === 0 && c !== created);if (!idle) break;this.collections.delete(idle[0]);
      }
    }
    const c = collection, listener = { request, callback };c.listeners.add(listener);
    defer(() => this.publish(c));
    return () => {
      c.listeners.delete(listener);
      this.releaseIdle(c);
    };
  }
  private async start(c: Collection) {
    await Promise.allSettled(BASE.map((source) => runProvider(source, {
      request: c.request, profile: c.profile, signal: c.controller.signal, http: this.http, goPlus: this.goPlus, honeypot: this.honeypot,
      update: (pools, status, pairs) => { c.pools.set(source, pools);if (pairs) c.pairs.set(source, pairs);c.states.set(source, status);this.publish(c); },
    })));
    c.done = true;c.lightDue = true;this.publish(c);this.clearTimers(c);
  }
  private releaseIdle(c: Collection) {
    setTimeout(() => {
      // Amount debounce can leave a gap between subscribers. Keep this bounded
      // collection running; cancel orphaned work once a different pair takes over.
      if (!c.listeners.size && !c.done && [...this.collections.values()].some((other) => other.id > c.id && other.listeners.size > 0)) {
        c.cancelled = true;c.controller.abort();
      }
    }, 0);
  }
  private clearTimers(c: Collection) {
    if (c.done) { clearTimeout(c.timer);clearTimeout(c.deadline); }
  }
  private publish(c: Collection) {
    for (const listener of [...c.listeners]) {
      const preferred = listener.request.type === 'light' && listener.request.afterVersion === undefined
        && !!c.profile.transit && !!transitSample(c.request, c.profile);
      const preferredState = c.states.get('transit')!;
      // Publish a connected source immediately; a pending preferred API must
      // not hold it until the light deadline. When that API wins, keep its
      // exact route pools separate from unrelated hints until full.
      const transitOnly = preferred && preferredState.status === 'ready' && !!c.pools.get('transit')?.length;
      const sourcePools = transitOnly ? [c.pools.get('transit')!] : [...c.pools.values()];
      const all = mergePools(sourcePools);
      const scope = sourceScope(listener.request, c.profile);
      const pairs = transitOnly ? [] : mergePairs([...c.pairs.values()]).filter((p) => !scope.blocked.has(p.token0) && !scope.blocked.has(p.token1));
      const pools = all.filter((p) => p.token0 && p.token1 && !scope.blocked.has(p.token0) && !scope.blocked.has(p.token1));
      const known = pools.filter((p) => p.protocol === 4 || p.protocol === 5 ? !!p.infinityKey : p.protocol === 2 ? !!p.key : p.protocol !== undefined);
      const normal = (a: Address) => (a.toLowerCase() === '0x0000000000000000000000000000000000000000' ? c.profile.wrappedNative : a).toLowerCase() as Address;
      const edges = new Set([...known, ...pairs].map((p) => pair(normal(p.token0!), normal(p.token1!))));
      const connected = currencyPaths(listener.request, c.profile, pools, pairs).some((path) => path.length === 1 || path.slice(1).some((b, i) => edges.has(pair(path[i], b)))
        && path.slice(1).every((b, i) => edges.has(pair(path[i], b)) || scope.common.has(path[i]) || scope.common.has(b)));
      const settled = c.done;
      if (listener.request.type === 'full' ? !settled : !connected && !c.lightDue && !settled && !(preferred && preferredState.status === 'ready' && all.length)) continue;
      const candidateVersion = version(all, pairs);
      if (listener.request.type === 'light' && listener.request.afterVersion !== undefined && !settled
        && (!connected || candidateVersion === listener.request.afterVersion)) continue;
      const states = [...c.states.values()].map((s) => ({ ...s }));
      const failed = states.some((s) => s.status === 'error'), available = states.some((s) => s.status === 'ready');
      const event: PoolSourceEvent = { type: listener.request.type, chainId: c.profile.chainId, requestKey: requestKey(listener.request), collectionId: c.id,
        status: all.length || pairs.length ? 'ready' : failed && !available ? 'error' : 'empty', dispatchReason: settled ? 'settled' : connected ? 'connected' : 'deadline',
        ...(pairs.length ? { pairs } : {}),
        pools, unresolved: all.filter((p) => !p.token0 || !p.token1 || p.protocol === undefined || p.protocol === 2 && !p.key ||
          (p.protocol === 4 || p.protocol === 5) && !p.infinityKey),
        candidateVersion, settled, coverage: failed || !settled || states.some((s) => s.coverage === 'partial') ? 'partial' : 'unknown', sources: states };
      c.listeners.delete(listener);
      try { listener.callback(event); } catch { /* A consumer cannot interrupt the other subscriptions. */ }
      this.releaseIdle(c);
    }
  }
  dispose() { for (const c of this.collections.values()) { c.controller.abort();clearTimeout(c.timer);clearTimeout(c.deadline); } this.collections.clear(); }
}
