import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  applyRpcProbeSummaries,
  clearRpcHealthForTests,
  getRpcEndpointHealth,
  getRpcEndpointRuntimeLatency,
  markRpcEndpointFailure,
  markRpcEndpointSuccess,
  orderRpcEndpoints,
  recordActiveRpcEndpointLatency,
} from '../../src/ecosystems/evm/domains/rpc/rpc-health-store';
import { reportRpcEndpointError } from '../../src/ecosystems/evm/domains/rpc/rpc-selector';
import type { RpcEndpointConfig } from '../../src/ecosystems/evm/domains/rpc/rpc-config';
import { RPC_NODE_CONFIG_REVISION } from '../../src/ecosystems/evm/config/node';

const endpoints: RpcEndpointConfig[] = [
  { id: 'a', chainId: 56, kind: 'http', source: 'configured', label: 'A', url: 'https://secret-a.test' },
  { id: 'b', chainId: 56, kind: 'http', source: 'configured', label: 'B', url: 'https://secret-b.test' },
];

describe('rpc health store', () => {
  beforeEach(() => {
    sessionStorage.clear();
    clearRpcHealthForTests();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-15T00:00:00Z'));
  });

  afterEach(() => {
    clearRpcHealthForTests();
    sessionStorage.clear();
    vi.useRealTimers();
  });

  it('orders by probe rank and persists no endpoint URL', () => {
    applyRpcProbeSummaries(56, [
      { endpointId: 'a', successCount: 3, medianRttMs: 50, jitterMs: 10, latestBlockNumber: 100n, headLag: 0 },
      { endpointId: 'b', successCount: 4, medianRttMs: 100, jitterMs: 20, latestBlockNumber: 100n, headLag: 0 },
    ]);

    expect(orderRpcEndpoints(endpoints).map((endpoint) => endpoint.id)).toEqual(['b', 'a']);
    const stored = sessionStorage.getItem('w.rpc-health.v1.56');
    expect(stored).toContain('"endpointId":"a"');
    expect(stored).not.toContain('secret-a');
    expect(stored).not.toContain('https://');
  });

  it('treats block differences inside the dynamic tolerance as fresh and ranks by RTT', () => {
    applyRpcProbeSummaries(56, [
      { endpointId: 'a', successCount: 4, medianRttMs: 30, headLag: 3, headLagTolerance: 4 },
      { endpointId: 'b', successCount: 4, medianRttMs: 180, headLag: 0, headLagTolerance: 4 },
    ]);

    expect(orderRpcEndpoints(endpoints).map((endpoint) => endpoint.id)).toEqual(['a', 'b']);
  });

  it('keeps a genuinely stale low-latency endpoint behind fresh nodes', () => {
    applyRpcProbeSummaries(56, [
      { endpointId: 'a', successCount: 4, medianRttMs: 30, headLag: 5, headLagTolerance: 4 },
      { endpointId: 'b', successCount: 4, medianRttMs: 180, headLag: 0, headLagTolerance: 4 },
    ]);

    expect(orderRpcEndpoints(endpoints).map((endpoint) => endpoint.id)).toEqual(['b', 'a']);
  });

  it('invalidates rankings written with the previous health snapshot schema', () => {
    sessionStorage.setItem('w.rpc-health.v1.56', JSON.stringify({
      schemaVersion: 2,
      configRevision: RPC_NODE_CONFIG_REVISION,
      endpoints: [
        { endpointId: 'a', rank: 1, consecutiveFailures: 0 },
        { endpointId: 'b', rank: 0, consecutiveFailures: 0 },
      ],
    }));

    expect(orderRpcEndpoints(endpoints).map((endpoint) => endpoint.id)).toEqual(['a', 'b']);
    expect(sessionStorage.getItem('w.rpc-health.v1.56')).toBeNull();
  });

  it('moves a rate-limited endpoint behind healthy fallbacks and restores it after success', () => {
    applyRpcProbeSummaries(56, [
      { endpointId: 'a', successCount: 4, medianRttMs: 20, headLag: 0 },
      { endpointId: 'b', successCount: 4, medianRttMs: 40, headLag: 0 },
    ]);
    markRpcEndpointFailure({ chainId: 56, endpointId: 'a', type: 'rate-limit', retryAfterMs: 30_000 });
    expect(orderRpcEndpoints(endpoints).map((endpoint) => endpoint.id)).toEqual(['b', 'a']);

    markRpcEndpointSuccess(56, 'a');
    expect(orderRpcEndpoints(endpoints).map((endpoint) => endpoint.id)).toEqual(['a', 'b']);
  });

  it('does not clear a runtime outage when an earlier successful probe is reused for ranking', () => {
    const summary = [{ endpointId: 'a', successCount: 4, medianRttMs: 20 }];
    applyRpcProbeSummaries(56, summary);
    const cooldownUntil = markRpcEndpointFailure({ chainId: 56, endpointId: 'a', type: 'unavailable' });
    applyRpcProbeSummaries(56, summary, false);
    expect(getRpcEndpointHealth(56, 'a')?.cooldownUntil).toBe(cooldownUntil);
  });

  it('requires two transient failures before cooling a node', () => {
    applyRpcProbeSummaries(56, [
      { endpointId: 'a', successCount: 4, medianRttMs: 20, headLag: 0 },
      { endpointId: 'b', successCount: 4, medianRttMs: 40, headLag: 0 },
    ]);
    markRpcEndpointFailure({ chainId: 56, endpointId: 'a', type: 'timeout' });
    expect(orderRpcEndpoints(endpoints).map((endpoint) => endpoint.id)).toEqual(['a', 'b']);
    markRpcEndpointFailure({ chainId: 56, endpointId: 'a', type: 'timeout' });
    expect(orderRpcEndpoints(endpoints).map((endpoint) => endpoint.id)).toEqual(['b', 'a']);
  });

  it('backs off sustained outages up to five minutes and resets after recovery', () => {
    for (const delay of [15_000, 30_000, 60_000, 120_000, 300_000, 300_000]) {
      expect(markRpcEndpointFailure({ chainId: 56, endpointId: 'a', type: 'unavailable' })).toBe(Date.now() + delay);
      vi.advanceTimersByTime(delay);
    }
    markRpcEndpointSuccess(56, 'a');
    expect(markRpcEndpointFailure({ chainId: 56, endpointId: 'a', type: 'unavailable' })).toBe(Date.now() + 15_000);
  });

  it('isolates explicit service outages but keeps contract errors healthy', () => {
    reportRpcEndpointError(endpoints[0]!, { code: -32000, message: 'service unavailable' });
    expect(getRpcEndpointHealth(56, 'a')?.cooldownUntil).toBeDefined();
    reportRpcEndpointError(endpoints[0]!, { code: 3, message: 'execution reverted: service unavailable' });
    expect(getRpcEndpointHealth(56, 'a')?.cooldownUntil).toBeUndefined();
  });

  it('does not penalize a node for a JSON-RPC business error', () => {
    applyRpcProbeSummaries(56, [
      { endpointId: 'a', successCount: 4, medianRttMs: 20, headLag: 0 },
      { endpointId: 'b', successCount: 4, medianRttMs: 40, headLag: 0 },
    ]);
    reportRpcEndpointError(endpoints[0]!, Object.assign(new Error('execution reverted'), { name: 'RpcRequestError' }));
    reportRpcEndpointError(endpoints[0]!, Object.assign(new Error('execution reverted'), { name: 'RpcRequestError' }));
    expect(orderRpcEndpoints(endpoints).map((endpoint) => endpoint.id)).toEqual(['a', 'b']);
  });

  it('keeps the latest five successful runtime samples without changing probe ranking', () => {
    applyRpcProbeSummaries(56, [
      { endpointId: 'a', successCount: 4, medianRttMs: 20, headLag: 0 },
      { endpointId: 'b', successCount: 4, medianRttMs: 40, headLag: 0 },
    ]);

    for (const latencyMs of [30, 1_000, 10, 20, 40, 50]) {
      recordActiveRpcEndpointLatency({ chainId: 56, endpointId: 'b', latencyMs });
    }

    expect(getRpcEndpointRuntimeLatency(56, 'b')).toEqual({
      medianRttMs: 40,
      observedAt: expect.any(Number),
      sampleCount: 5,
    });
    expect(orderRpcEndpoints(endpoints).map((endpoint) => endpoint.id)).toEqual(['a', 'b']);
    expect(sessionStorage.getItem('w.rpc-health.v1.56')).not.toContain('sampleCount');
    expect(sessionStorage.getItem('w.rpc-health.v1.56')).not.toContain('observedAt');
  });
});
