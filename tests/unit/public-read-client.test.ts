import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearPublicReadClientCacheForTests,
  createPublicEstimateGasClient,
  createPublicReadBatchClient,
  createPublicReadClient,
  createPublicReadEndpointClient,
} from '../../src/ecosystems/evm/domains/rpc/public-read-client';
import { readDirectCall } from '../../src/ecosystems/evm/domains/rpc/read-multicall';
import {
  clearRpcSelectionForTests,
  getSelectedRpcEndpoints,
  markSelectedRpcBatchUnsupported,
  reportRpcEndpointError,
  setSelectedRpcEndpointsForTests,
  type RuntimeRpcEndpoint,
} from '../../src/ecosystems/evm/domains/rpc/rpc-selector';
import { getRpcEndpointHealth, markActiveRpcEndpoint } from '../../src/ecosystems/evm/domains/rpc/rpc-health-store';
import { readRpcFooterStatus } from '../../src/ecosystems/evm/runtime/rpc-footer-status-runtime';

const monitoredEndpoints: RuntimeRpcEndpoint[] = ['primary', 'backup'].map((id) => ({
  id, chainId: 56, kind: 'http', source: 'configured', label: id,
  url: `https://${id}.example/`, batchSupported: true,
}));

function rpcResponse(init?: RequestInit, error?: { code: number; message: string; data?: string }) {
  const payload = JSON.parse(String(init?.body));
  const response = (request: { id: number }) => ({
    id: request.id, jsonrpc: '2.0', ...(error ? { error } : { result: '0x1234' }),
  });
  return new Response(JSON.stringify(Array.isArray(payload) ? payload.map(response) : response(payload)), {
    status: 200, headers: { 'content-type': 'application/json' },
  });
}

describe('public read client', () => {
  beforeEach(() => {
    sessionStorage.clear();
    clearRpcSelectionForTests();
    clearPublicReadClientCacheForTests();
    vi.stubGlobal('WebSocket', undefined);
  });

  it('reuses public read client for the same chain and endpoint signature', () => {
    const first = createPublicReadClient(56);
    const second = createPublicReadClient(56);

    expect(second).toBe(first);
  });

  afterEach(() => {
    clearRpcSelectionForTests();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('estimates the exact transaction once on the selected built-in endpoint', async () => {
    setSelectedRpcEndpointsForTests(56, monitoredEndpoints);
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => rpcResponse(init));
    vi.stubGlobal('fetch', fetchMock);
    const tx = {
      account: '0x1111111111111111111111111111111111111111',
      to: '0x2222222222222222222222222222222222222222',
      data: '0x1234', value: 10n, gasPrice: 50_000_000n,
    } as const;
    await expect(createPublicEstimateGasClient(56).estimateGas(tx)).resolves.toBe(0x1234n);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[0]?.[0]).toBe(monitoredEndpoints[0]!.url);
    const request = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(request).toMatchObject({ method: 'eth_estimateGas', params: [{
      from: tx.account, to: tx.to, data: tx.data, value: '0xa', gasPrice: '0x2faf080',
    }] });
  });

  it.each(['network', 'revert'])('does not retry or switch endpoints after an estimate failure: %s', async (kind) => {
    setSelectedRpcEndpointsForTests(56, monitoredEndpoints);
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      if (kind === 'network') throw new TypeError('Failed to fetch');
      return rpcResponse(init, { code: 3, message: 'execution reverted', data: '0x' });
    });
    vi.stubGlobal('fetch', fetchMock);
    await expect(createPublicEstimateGasClient(56).estimateGas({
      account: '0x1111111111111111111111111111111111111111',
      to: '0x2222222222222222222222222222222222222222', data: '0x1234',
    })).rejects.toBeTruthy();
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[0]?.[0]).toBe(monitoredEndpoints[0]!.url);
  });

  it('selects an available endpoint before estimation and fails locally when all are cooling down', async () => {
    setSelectedRpcEndpointsForTests(56, monitoredEndpoints);
    const rateLimit = Object.assign(new Error('Too many requests'), { code: 429 });
    reportRpcEndpointError(monitoredEndpoints[0]!, rateLimit);
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => rpcResponse(init));
    vi.stubGlobal('fetch', fetchMock);
    await createPublicEstimateGasClient(56).estimateGas({
      account: '0x1111111111111111111111111111111111111111',
      to: '0x2222222222222222222222222222222222222222', data: '0x1234',
    });
    expect(fetchMock.mock.calls[0]?.[0]).toBe(monitoredEndpoints[1]!.url);
    reportRpcEndpointError(monitoredEndpoints[1]!, rateLimit);
    expect(() => createPublicEstimateGasClient(56)).toThrow();
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('counts one failed HTTP request once and switches the footer to the working fallback', async () => {
    setSelectedRpcEndpointsForTests(56, monitoredEndpoints);
    markActiveRpcEndpoint(56, 'primary');
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === monitoredEndpoints[0]!.url) throw new TypeError('Failed to fetch');
      return rpcResponse(init);
    });
    vi.stubGlobal('fetch', fetchMock);
    const client = createPublicReadClient(56);
    await expect(client.request({ method: 'eth_blockNumber' })).resolves.toBe('0x1234');
    expect(getRpcEndpointHealth(56, 'primary')?.consecutiveFailures).toBe(1);
    expect(getRpcEndpointHealth(56, 'primary')?.cooldownUntil).toBeUndefined();
    expect(readRpcFooterStatus(56)).toMatchObject({ id: 'backup', unavailable: false });

    await client.request({ method: 'eth_blockNumber' });
    expect(getRpcEndpointHealth(56, 'primary')?.consecutiveFailures).toBe(2);
    fetchMock.mockClear();
    await client.request({ method: 'eth_blockNumber' });
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[0]?.[0]).toBe(monitoredEndpoints[1]!.url);
  });

  it('does not penalize concurrent contract reverts or fail over to repeat them', async () => {
    setSelectedRpcEndpointsForTests(56, monitoredEndpoints);
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => rpcResponse(init, {
      code: -32000, message: 'execution reverted: Cooldown: trade too soon', data: '0x08c379a0',
    }));
    vi.stubGlobal('fetch', fetchMock);
    const client = createPublicReadClient(56);
    const results = await Promise.allSettled([1, 2, 3].map(() => client.request({
      method: 'eth_call', params: [{ to: '0x1111111111111111111111111111111111111111', data: '0x1234' }, 'latest'],
    })));
    expect(results.every((result) => result.status === 'rejected')).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(getRpcEndpointHealth(56, 'primary')?.consecutiveFailures ?? 0).toBe(0);
    expect(getRpcEndpointHealth(56, 'primary')?.cooldownUntil).toBeUndefined();
  });

  it.each(['rate limited', JSON.stringify({ error: { code: -32005, message: 'limit exceeded' } })])('preserves Retry-After and counts an HTTP 429 only once: %s', async (body) => {
    setSelectedRpcEndpointsForTests(56, monitoredEndpoints);
    vi.stubGlobal('fetch', vi.fn(async () => new Response(body, {
      status: 429, headers: { 'retry-after': '40' },
    })));
    const startedAt = Date.now();
    await expect(createPublicReadEndpointClient(monitoredEndpoints[0]!).request({ method: 'eth_blockNumber' })).rejects.toBeTruthy();
    const health = getRpcEndpointHealth(56, 'primary');
    expect(health?.consecutiveFailures).toBe(1);
    expect(health?.lastFailureType).toBe('rate-limit');
    expect(health!.cooldownUntil! - startedAt).toBeGreaterThanOrEqual(40_000);
    expect(health!.cooldownUntil! - startedAt).toBeLessThan(41_000);
  });

  it('recognizes JSON-RPC rate limits in HTTP 200 responses', async () => {
    setSelectedRpcEndpointsForTests(56, monitoredEndpoints);
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => rpcResponse(init, {
      code: 429, message: 'Too many requests',
    })));
    await expect(createPublicReadEndpointClient(monitoredEndpoints[0]!).request({ method: 'eth_blockNumber' })).rejects.toBeTruthy();
    expect(getRpcEndpointHealth(56, 'primary')).toMatchObject({ consecutiveFailures: 1, lastFailureType: 'rate-limit' });
  });

  it('does not penalize an explicitly cancelled request', async () => {
    setSelectedRpcEndpointsForTests(56, monitoredEndpoints);
    const controller = new AbortController();
    vi.stubGlobal('fetch', vi.fn(async () => {
      controller.abort();
      throw new DOMException('The operation was aborted', 'AbortError');
    }));
    await expect(createPublicReadEndpointClient(monitoredEndpoints[0]!).request(
      { method: 'eth_blockNumber' }, { signal: controller.signal },
    )).rejects.toBeTruthy();
    expect(getRpcEndpointHealth(56, 'primary')).toBeUndefined();
  });

  it('counts a real timeout once and completes through a backup', async () => {
    vi.useFakeTimers();
    setSelectedRpcEndpointsForTests(56, monitoredEndpoints);
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url === monitoredEndpoints[1]!.url) return rpcResponse(init);
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      });
    }));
    const result = createPublicReadClient(56).request({ method: 'eth_blockNumber' });
    await vi.advanceTimersByTimeAsync(10_001);
    await expect(result).resolves.toBe('0x1234');
    expect(getRpcEndpointHealth(56, 'primary')).toMatchObject({ consecutiveFailures: 1, lastFailureType: 'timeout' });
    expect(readRpcFooterStatus(56)).toMatchObject({ id: 'backup', unavailable: false });
  });

  it('counts a shared batch network failure once', async () => {
    setSelectedRpcEndpointsForTests(56, monitoredEndpoints);
    const fetchMock = vi.fn(async () => { throw new TypeError('Failed to fetch'); });
    vi.stubGlobal('fetch', fetchMock);
    const client = createPublicReadBatchClient(56)!;
    await Promise.allSettled([
      client.request({ method: 'eth_blockNumber' }),
      client.request({ method: 'eth_chainId' }),
    ]);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(getRpcEndpointHealth(56, 'primary')?.consecutiveFailures).toBe(1);
  });

  it('sends two calls through one HTTP JSON-RPC batch request', async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const payload = JSON.parse(String(init?.body));
      const requests = Array.isArray(payload) ? payload : [payload];
      return new Response(JSON.stringify(requests.map((request: { id: number; method: string }) => ({
        id: request.id,
        jsonrpc: '2.0',
        result: request.method === 'eth_chainId' ? '0x38' : request.method === 'eth_blockNumber' ? '0x10' : '0x',
      }))), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const client = createPublicReadBatchClient(56);
    expect(client).toBeDefined();
    await Promise.all([
      client!.call({ to: '0x1111111111111111111111111111111111111111', data: '0x1234' }),
      client!.call({ to: '0x2222222222222222222222222222222222222222', data: '0x5678' }),
    ]);

    expect(fetchMock).toHaveBeenCalledOnce();
    const requestBody = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(requestBody).toHaveLength(2);
    expect(requestBody.map((request: { method: string }) => request.method)).toEqual(['eth_call', 'eth_call']);
  });

  it('does not create a batch client for an HTTP endpoint without JSON-RPC batch support', async () => {
    expect(createPublicReadBatchClient(56)).toBeDefined();
    const batchEndpointCount = getSelectedRpcEndpoints(56).filter((endpoint) => endpoint.batchSupported).length;
    for (let index = 0; index < batchEndpointCount; index += 1) markSelectedRpcBatchUnsupported(56);
    expect(createPublicReadBatchClient(56)).toBeUndefined();
  });

  it('keeps a single direct read targeted at the requested contract', async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const payload = JSON.parse(String(init?.body));
      const requests = Array.isArray(payload) ? payload : [payload];
      const responses = requests.map((request: { id: number; method: string }) => ({
        id: request.id,
        jsonrpc: '2.0',
        result: request.method === 'eth_chainId' ? '0x38' : request.method === 'eth_blockNumber' ? '0x10' : '0x1234',
      }));
      return new Response(JSON.stringify(Array.isArray(payload) ? responses : responses[0]), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
    await expect(readDirectCall({
      chainId: 56,
      call: {
        target: '0x1111111111111111111111111111111111111111',
        allowFailure: false,
        callData: '0xabcd',
      },
    })).resolves.toEqual({ success: true, returnData: '0x1234' });

    expect(fetchMock).toHaveBeenCalledOnce();
    const requestBody = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(Array.isArray(requestBody)).toBe(false);
    expect(requestBody.method).toBe('eth_call');
    expect(requestBody.params[0].to).toBe('0x1111111111111111111111111111111111111111');
  });
});
