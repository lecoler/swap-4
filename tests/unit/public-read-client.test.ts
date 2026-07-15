import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearPublicReadClientCacheForTests,
  createPublicReadBatchClient,
  createPublicReadClient,
} from '../../src/ecosystems/evm/domains/rpc/public-read-client';
import { readDirectCall } from '../../src/ecosystems/evm/domains/rpc/read-multicall';
import { clearRpcSelectionForTests, startRpcSelection } from '../../src/ecosystems/evm/domains/rpc/rpc-selector';

describe('public read client', () => {
  beforeEach(() => {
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
    vi.unstubAllGlobals();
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
    await startRpcSelection({ chainId: 56 });
    fetchMock.mockClear();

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
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        id: null,
        error: { code: -32600, message: 'batch requests are not supported' },
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 1, result: '0x38' }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await startRpcSelection({ chainId: 56 });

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
    await startRpcSelection({ chainId: 56 });
    fetchMock.mockClear();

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
