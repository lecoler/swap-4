import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearPublicReadClientCacheForTests,
  createPublicReadBatchClient,
  createPublicReadClient,
  createPublicReadEndpointClient,
} from '../../src/ecosystems/evm/domains/rpc/public-read-client';
import {
  clearRpcSelectionForTests,
  getAvailableRpcEndpoints,
  reportRpcEndpointError,
  reportRpcEndpointSuccess,
  setSelectedRpcEndpointsForTests,
  type RuntimeRpcEndpoint,
} from '../../src/ecosystems/evm/domains/rpc/rpc-selector';
import { getRpcEndpointHealth, markRpcEndpointFailure } from '../../src/ecosystems/evm/domains/rpc/rpc-health-store';
import { callUnifiedRpcWithFailover, clearUnifiedRpcStateForTests } from '../../src/ecosystems/evm/domains/unified/core/rpc-client';
import { callRouteFiRpcWithFailover, clearRouteFiQuoteRpcStateForTests } from '../../src/ecosystems/evm/domains/routefi/onchain/quote-rpc-client';
import { isRetryableRouteFiRpcError } from '../../src/ecosystems/evm/domains/routefi/onchain/rpc-error-policy';
import { readRpcFooterStatus } from '../../src/ecosystems/evm/runtime/rpc-footer-status-runtime';

const endpoints: RuntimeRpcEndpoint[] = ['a', 'b'].map((id) => ({
  id, chainId: 56, kind: 'http', source: 'configured', label: id,
  url: `https://${id}.invalid/`, batchSupported: true,
}));
const input = { to: '0x1111111111111111111111111111111111111111' as const, data: '0x1234' as const };
const balanceRequest: { method: 'eth_getBalance'; params: [`0x${string}`, 'latest'] } = {
  method: 'eth_getBalance', params: [input.to, 'latest'],
};

function rpcResponse(init?: RequestInit): Response {
  const payload = JSON.parse(String(init?.body));
  const response = ({ id }: { id: number }) => ({ jsonrpc: '2.0', id, result: '0x1234' });
  return new Response(JSON.stringify(Array.isArray(payload) ? payload.map(response) : response(payload)));
}

// Batch 调度也使用假时钟；在发起后立刻注册拒绝处理，避免制造未处理的 rejection。
async function settle(call: () => Promise<unknown>) {
  const result = call().then(
    (value) => ({ ok: true as const, value }),
    (error: unknown) => ({ ok: false as const, error }),
  );
  await vi.advanceTimersByTimeAsync(0);
  return result;
}

describe('RPC outage recovery', () => {
  beforeEach(() => {
    sessionStorage.clear();
    clearRpcSelectionForTests();
    clearPublicReadClientCacheForTests();
    clearUnifiedRpcStateForTests();
    clearRouteFiQuoteRpcStateForTests();
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    setSelectedRpcEndpointsForTests(56, endpoints);
  });

  afterEach(() => {
    clearRpcSelectionForTests();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it.each(['public', 'unified', 'routefi', 'cached-endpoint', 'cached-batch'] as const)(
    'stops business requests during cooldown and resumes after recovery: %s', async (mode) => {
      const selected = mode.startsWith('cached-') ? endpoints.slice(0, 1) : endpoints;
      setSelectedRpcEndpointsForTests(56, selected);
      // 在故障前创建并保留 client，保证测试覆盖长期缓存的客户端。
      const publicClient = createPublicReadClient(56);
      const endpointClient = createPublicReadEndpointClient(endpoints[0]!);
      const batchClient = createPublicReadBatchClient(56)!;
      const call = () => {
        if (mode === 'public') return publicClient.request(balanceRequest);
        if (mode === 'cached-endpoint') return endpointClient.request(balanceRequest);
        if (mode === 'cached-batch') return batchClient.request(balanceRequest);
        return mode === 'unified' ? callUnifiedRpcWithFailover(56, input) : callRouteFiRpcWithFailover(56, input);
      };
      let healthy = false;
      const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
        if (!healthy) throw new TypeError('Failed to fetch');
        return rpcResponse(init);
      });
      vi.stubGlobal('fetch', fetchMock);

      expect((await settle(call)).ok).toBe(false);
      await vi.advanceTimersByTimeAsync(1_500);
      expect((await settle(call)).ok).toBe(false);
      const cooldownUntil = getRpcEndpointHealth(56, 'a')!.cooldownUntil!;
      expect(cooldownUntil).toBe(Date.now() + 15_000);
      for (let index = 2; index < 10; index += 1) {
        await vi.advanceTimersByTimeAsync(1_500);
        const result = await settle(call);
        expect(result.ok).toBe(false);
        if (!result.ok) expect(isRetryableRouteFiRpcError(result.error)).toBe(true);
      }
      expect(fetchMock).toHaveBeenCalledTimes(selected.length * 2);
      expect(getRpcEndpointHealth(56, 'a')).toMatchObject({ consecutiveFailures: 2, cooldownUntil });
      expect(readRpcFooterStatus(56).unavailable).toBe(true);
      expect(createPublicReadBatchClient(56)).toBeUndefined();

      healthy = true;
      fetchMock.mockClear();
      await vi.advanceTimersByTimeAsync(cooldownUntil - Date.now());
      expect(fetchMock).toHaveBeenCalledTimes(selected.length);
      for (const [, init] of fetchMock.mock.calls) {
        expect(JSON.parse(String(init?.body)).method).toBe('eth_blockNumber');
      }
      expect(readRpcFooterStatus(56).unavailable).toBe(false);
      expect((await settle(call)).ok).toBe(true);
      expect(fetchMock).toHaveBeenCalledTimes(selected.length + 1);
    },
  );

  it('deduplicates pending probes and keeps business requests blocked at the recovery deadline', async () => {
    const completions: Array<() => void> = [];
    const fetchMock = vi.fn((_url: string, init?: RequestInit) => new Promise<Response>((resolve) => {
      completions.push(() => resolve(rpcResponse(init)));
    }));
    vi.stubGlobal('fetch', fetchMock);
    for (const endpoint of endpoints) {
      reportRpcEndpointError(endpoint, new TypeError('Failed to fetch'));
      reportRpcEndpointError(endpoint, new TypeError('Failed to fetch'));
    }
    await vi.advanceTimersByTimeAsync(15_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    for (let index = 0; index < 10; index += 1) {
      expect(getAvailableRpcEndpoints(56)).toEqual([]);
      expect((await settle(() => createPublicReadClient(56).request(balanceRequest))).ok).toBe(false);
    }
    expect(readRpcFooterStatus(56).unavailable).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    for (const complete of completions) complete();
    await vi.advanceTimersByTimeAsync(0);
    expect(getAvailableRpcEndpoints(56)).toHaveLength(2);
    expect(readRpcFooterStatus(56).unavailable).toBe(false);
  });

  it('keeps the recovery deadline despite late failures and repeats a failed probe only after another cooldown', async () => {
    const endpoint = endpoints[0]!;
    const fetchMock = vi.fn(async () => { throw new TypeError('Failed to fetch'); });
    vi.stubGlobal('fetch', fetchMock);
    reportRpcEndpointError(endpoint, new TypeError('Failed to fetch'));
    reportRpcEndpointError(endpoint, new TypeError('Failed to fetch'));
    const cooldownUntil = getRpcEndpointHealth(56, endpoint.id)!.cooldownUntil!;
    for (let index = 0; index < 10; index += 1) {
      await vi.advanceTimersByTimeAsync(1_000);
      reportRpcEndpointError(endpoint, new TypeError('Late network failure'));
    }
    expect(getRpcEndpointHealth(56, endpoint.id)).toMatchObject({ consecutiveFailures: 2, cooldownUntil });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(getRpcEndpointHealth(56, endpoint.id)).toMatchObject({ consecutiveFailures: 3, cooldownUntil: Date.now() + 30_000 });
    await vi.advanceTimersByTimeAsync(29_999);
    expect(fetchMock).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('reattaches one recovery probe to a persisted expired cooldown', async () => {
    // 模拟只从 sessionStorage 恢复健康状态，没有对应内存定时器。
    markRpcEndpointFailure({ chainId: 56, endpointId: 'a', type: 'unavailable' });
    clearRpcSelectionForTests();
    setSelectedRpcEndpointsForTests(56, endpoints.slice(0, 1));
    await vi.advanceTimersByTimeAsync(16_000);
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => rpcResponse(init));
    vi.stubGlobal('fetch', fetchMock);
    expect(getAvailableRpcEndpoints(56)).toEqual([]);
    expect(getAvailableRpcEndpoints(56)).toEqual([]);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(getAvailableRpcEndpoints(56)).toHaveLength(1);
  });

  it('honors Retry-After on both late responses and recovery probes', async () => {
    const endpoint = endpoints[0]!;
    const rateLimit = (seconds: number) => ({ status: 429, headers: new Headers({ 'retry-after': String(seconds) }) });
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response('', {
      status: 429, headers: { 'retry-after': '60' },
    }));
    vi.stubGlobal('fetch', fetchMock);
    reportRpcEndpointError(endpoint, rateLimit(40));
    await vi.advanceTimersByTimeAsync(10_000);
    reportRpcEndpointError(endpoint, rateLimit(50));
    await vi.advanceTimersByTimeAsync(30_000);
    expect(fetchMock).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(getRpcEndpointHealth(56, endpoint.id)).toMatchObject({
      lastFailureType: 'rate-limit', cooldownUntil: Date.now() + 60_000,
    });
    fetchMock.mockImplementation(async (_url, init) => rpcResponse(init));
    await vi.advanceTimersByTimeAsync(59_999);
    expect(fetchMock).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(getRpcEndpointHealth(56, endpoint.id)?.cooldownUntil).toBeUndefined();
  });

  it('continues recovery after a WebSocket probe cannot be constructed', async () => {
    const endpoint: RuntimeRpcEndpoint = { ...endpoints[0]!, kind: 'wss', url: 'wss://a.invalid/' };
    setSelectedRpcEndpointsForTests(56, [endpoint]);
    const construct = vi.fn(() => { throw new Error('WebSocket unavailable'); });
    vi.stubGlobal('WebSocket', class { constructor() { construct(); } });
    reportRpcEndpointError(endpoint, new TypeError('Network error'));
    reportRpcEndpointError(endpoint, new TypeError('Network error'));
    await vi.advanceTimersByTimeAsync(15_000);
    expect(construct).toHaveBeenCalledOnce();
    expect(getRpcEndpointHealth(56, endpoint.id)?.cooldownUntil).toBe(Date.now() + 30_000);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(construct).toHaveBeenCalledTimes(2);
  });

  it('cancels scheduled recovery after an in-flight business request succeeds', async () => {
    const endpoint = endpoints[0]!;
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    reportRpcEndpointError(endpoint, new TypeError('Failed to fetch'));
    reportRpcEndpointError(endpoint, new TypeError('Failed to fetch'));
    reportRpcEndpointSuccess(endpoint);
    await vi.advanceTimersByTimeAsync(16_000);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(getRpcEndpointHealth(56, endpoint.id)?.cooldownUntil).toBeUndefined();
  });

  it('ignores a late failed recovery probe after a business response has restored the endpoint', async () => {
    const endpoint = endpoints[0]!;
    let failProbe!: () => void;
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((_resolve, reject) => {
      failProbe = () => reject(new TypeError('Late probe failure'));
    })));
    reportRpcEndpointError(endpoint, new TypeError('Failed to fetch'));
    reportRpcEndpointError(endpoint, new TypeError('Failed to fetch'));
    await vi.advanceTimersByTimeAsync(15_000);
    reportRpcEndpointSuccess(endpoint);
    failProbe();
    await vi.advanceTimersByTimeAsync(0);
    expect(getRpcEndpointHealth(56, endpoint.id)).toMatchObject({ consecutiveFailures: 0, cooldownUntil: undefined });
  });
});
