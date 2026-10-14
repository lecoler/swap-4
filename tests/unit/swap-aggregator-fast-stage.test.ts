import { describe, expect, it, vi } from 'vitest';
import type { Address } from 'viem';
import type { AggregatorClient } from '../../src/ecosystems/evm/domains/swap-aggregator/client';
import type { DiscoveryRequest, KnownPoolRoutes } from '../../src/ecosystems/evm/domains/swap-aggregator/types';
import { createSourceCandidates } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/source-candidates';
import type { PoolSourceEvent, PoolSourceService, SourceProfile } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/types';
import { EMPTY_BOUNDARY } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';

const a = (n: number) => `0x${n.toString(16).padStart(40, '0')}` as Address;
function fixture(needsRecovery = false) {
  const request: DiscoveryRequest = { tokenIn: a(1), tokenOut: a(2), wrappedNative: a(3), maxHops: 4n,
    intermediates: [], v2Sources: [{ factory: a(4) }], v3Sources: [], v4Sources: [] };
  const callbacks = new Map<string, (event: PoolSourceEvent) => void>();
  const stops: ReturnType<typeof vi.fn>[] = [];
  const subscribe: PoolSourceService['subscribe'] = (r, cb) => { callbacks.set(r.type, cb);const stop = vi.fn();stops.push(stop);return stop; };
  const discover = vi.fn(async () => ({ ...request, pools: [], depths: [], depthStates: [], failures: [],
    first: EMPTY_BOUNDARY, last: EMPTY_BOUNDARY, hasRoute: false, discoveryComplete: true }));
  const client = { deployment: { chainId: 4663, revision: 'test' }, discover } as unknown as AggregatorClient;
  const profile: SourceProfile = { chainId: 4663, revision: 'test', common: [a(2)], hot: [], wrappedNative: a(3),
    managers: [], networks: {}, lightMs: 10, cacheMs: 30000, timeoutMs: 5000 };
  const fast: KnownPoolRoutes = { ...request, kind: 'known-pools', pools: [], first: EMPTY_BOUNDARY, last: EMPTY_BOUNDARY };
  const event = (type: 'light' | 'full'): PoolSourceEvent => ({ type, chainId: 4663, requestKey: '', collectionId: 1,
    status: 'empty', dispatchReason: 'settled', pools: [], unresolved: [], candidateVersion: type,
    settled: type === 'full', coverage: 'unknown', sources: [] });
  let finish!: (value: KnownPoolRoutes | undefined) => void;
  const fastRoutes = new Promise<KnownPoolRoutes | undefined>((resolve) => { finish = resolve; });
  const waiting = vi.fn();
  const stages = createSourceCandidates({ subscribe }, () => profile, { commonTokens: () => [a(2)], v4TemplatesForPair: () => [],
    templateRevision: 'test' })(request, client, { current: () => true, fastRoutes, needsRecovery: () => needsRecovery, onSourceWait: waiting });
  return { stages, callbacks, stops, discover, fast, event, finish, waiting };
}

describe('preferred chain fast route and complete source discovery', () => {
  it('quotes the preferred route before local discovery, then consumes full without another light search', async () => {
    const f = fixture(), first = f.stages.next();
    f.callbacks.get('light')!(f.event('light'));f.finish(f.fast);
    expect((await first).value).toBe(f.fast);expect(f.discover).not.toHaveBeenCalled();
    expect(f.waiting).not.toHaveBeenCalled();
    const next = f.stages.next();f.callbacks.get('light')!(f.event('light'));
    await Promise.resolve();expect(f.discover).not.toHaveBeenCalled();
    f.callbacks.get('full')!(f.event('full'));await next;
    while (!(await f.stages.next()).done) { /* Drain the single complete graph. */ }
    expect(f.discover).toHaveBeenCalledOnce();expect(f.stops.every((stop) => stop.mock.calls.length === 1)).toBe(true);
  });
  it.each([false, true])('keeps normal local fallback when the preferred route is absent or fails its current quote (%s)', async (hasRoute) => {
    const f = fixture(true), first = f.stages.next();f.finish(hasRoute ? f.fast : undefined);
    if (hasRoute) { expect((await first).value).toBe(f.fast);await f.stages.next(); } else await first;
    expect(f.discover).toHaveBeenCalledOnce();await f.stages.return(undefined);
  });
  it('uses an already complete source graph without waiting for a slow preferred RPC', async () => {
    const f = fixture(), first = f.stages.next();f.callbacks.get('full')!(f.event('full'));
    expect((await first).value).not.toHaveProperty('kind');
    expect((await f.stages.next()).done).toBe(true);expect(f.discover).toHaveBeenCalledOnce();
    f.finish(f.fast);
  });
});
