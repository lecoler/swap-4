import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  calculateRpcHeadLagTolerance,
  clearRpcSelectionForTests,
  getSelectedRpcEndpoints,
  getAvailableRpcEndpoints,
  refreshRpcSelection,
  startQuickRpcSelection,
  startRpcSelection,
} from '../../src/ecosystems/evm/domains/rpc/rpc-selector';

describe('rpc selector', () => {
  beforeEach(() => {
    sessionStorage.clear();
    clearRpcSelectionForTests();
    vi.stubGlobal('WebSocket', undefined);
  });

  afterEach(() => {
    clearRpcSelectionForTests();
    vi.unstubAllGlobals();
  });

  it('isolates full-probe failures and does not reprobe them during another selection', async () => {
    const fetchMock = vi.fn(async () => { throw new TypeError('Failed to fetch'); });
    vi.stubGlobal('fetch', fetchMock);
    await startRpcSelection({ chainId: 56 });
    expect(getAvailableRpcEndpoints(56)).toEqual([]);
    const count = fetchMock.mock.calls.length;
    expect(count).toBeGreaterThan(0);
    await refreshRpcSelection({ chainId: 56 });
    expect(fetchMock).toHaveBeenCalledTimes(count);
  });

  it('derives block lag tolerance from observation skew and expected block time', () => {
    const observations = [
      { latestBlockObservedAtMs: 1_000 },
      { latestBlockObservedAtMs: 2_100 },
    ];

    expect(calculateRpcHeadLagTolerance(observations, 450)).toBe(4);
    expect(calculateRpcHeadLagTolerance(observations, 12_000)).toBe(1);
    expect(calculateRpcHeadLagTolerance([
      { latestBlockObservedAtMs: 1_000 },
      { latestBlockObservedAtMs: 4_000 },
    ], 450)).toBe(5);
    expect(calculateRpcHeadLagTolerance([], 450)).toBe(1);
  });

  it('does not include injected wallet endpoints in selected RPC endpoints', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify([
          { id: 1, result: '0x38' },
          { id: 2, result: '0x123' },
        ]), { status: 200 }),
      ),
    );

    await startRpcSelection({ chainId: 56 });
    const endpoints = getSelectedRpcEndpoints(56);

    expect(endpoints.length).toBeGreaterThan(0);
    expect(endpoints.some((endpoint) => endpoint.id.startsWith('injected:'))).toBe(false);
  });

  it('dedupes the one-sample startup selection before the full selection', async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const request = JSON.parse(String(init?.body)) as { id: number };
      return new Response(JSON.stringify({ id: request.id, result: '0x123' }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const first = startQuickRpcSelection({ chainId: 56 });
    const second = startQuickRpcSelection({ chainId: 56 });
    expect(first).toBe(second);
    await first;
    const quickCallCount = fetchMock.mock.calls.length;
    expect(quickCallCount).toBeGreaterThan(0);
    expect(quickCallCount).toBeLessThanOrEqual(2);
    expect(getSelectedRpcEndpoints(56).length).toBeGreaterThanOrEqual(quickCallCount);

    await startRpcSelection({ chainId: 56 });
    expect(fetchMock.mock.calls.length).toBeGreaterThan(quickCallCount);
  });

  it('reruns probes when a chain change requests a fresh selection', async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const request = JSON.parse(String(init?.body)) as { id: number };
      return new Response(JSON.stringify({ id: request.id, result: '0x123' }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);

    await startRpcSelection({ chainId: 56 });
    const firstCallCount = fetchMock.mock.calls.length;
    const firstRefresh = refreshRpcSelection({ chainId: 56 });
    const duplicateRefresh = refreshRpcSelection({ chainId: 56 });

    expect(duplicateRefresh).toBe(firstRefresh);
    await firstRefresh;
    expect(fetchMock.mock.calls.length).toBeGreaterThan(firstCallCount);
  });
});
