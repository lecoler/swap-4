import { afterEach, describe, expect, it, vi } from 'vitest';
import { getNodeRealRpcUrl } from '../../src/ecosystems/evm/domains/rpc/nodereal';
import { clearRpcSelectionForTests, probeRpcEndpoint } from '../../src/ecosystems/evm/domains/rpc/rpc-selector';

describe('rpc configuration', () => {
  afterEach(() => {
    clearRpcSelectionForTests();
    vi.useRealTimers();
    vi.doUnmock('../../src/ecosystems/evm/config/node');
    vi.resetModules();
    vi.unstubAllGlobals();
  });

  it('builds NodeReal BSC HTTP and WSS URLs', () => {
    expect(getNodeRealRpcUrl({ chainId: 56, key: 'abc', transport: 'http' })).toBe(
      'https://bsc-mainnet.nodereal.io/v1/abc',
    );
    expect(getNodeRealRpcUrl({ chainId: 56, key: 'abc', transport: 'wss' })).toBe(
      'wss://bsc-mainnet.nodereal.io/ws/v1/abc',
    );
    expect(getNodeRealRpcUrl({ chainId: 1, key: 'abc', transport: 'http' })).toBeNull();
  });

  it('merges structured NodeReal and configured HTTP endpoints', async () => {
    vi.resetModules();
    vi.doMock('../../src/ecosystems/evm/config/node', () => ({
      getRpcNodeConfig: () => ({
        probeIntervalMs: 450,
        nodeReal: [
          { id: 'http-only', key: 'http-key', transports: ['http'], verifiedChainId: 56, httpBatchSupported: true },
          { id: 'wss-only', key: 'wss-key', transports: ['wss'], verifiedChainId: 56 },
          { id: 'both', key: 'both-key', transports: ['http', 'wss'], verifiedChainId: 56, httpBatchSupported: false },
        ],
        httpNodes: [{ id: 'public', url: 'https://public-rpc.test', verifiedChainId: 56, batchSupported: true }],
        wssNodes: [{ id: 'public-wss', url: 'wss://public-rpc.test', verifiedChainId: 56 }],
      }),
    }));
    const { getConfiguredRpcEndpoints } = await import('../../src/ecosystems/evm/domains/rpc/rpc-config');
    const endpoints = getConfiguredRpcEndpoints(56);

    expect(endpoints).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'http-only:http', kind: 'http', batchSupported: true }),
      expect.objectContaining({ id: 'wss-only:wss', kind: 'wss', batchSupported: false }),
      expect.objectContaining({ id: 'both:http', kind: 'http', batchSupported: false }),
      expect.objectContaining({ id: 'both:wss', kind: 'wss', batchSupported: false }),
      expect.objectContaining({ id: 'public', kind: 'http', url: 'https://public-rpc.test', batchSupported: true }),
      expect.objectContaining({ id: 'public-wss', kind: 'wss', url: 'wss://public-rpc.test', batchSupported: false }),
    ]));
  });

  it('probes HTTP endpoints only with a single eth_blockNumber request per sample', async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      expect(Array.isArray(body)).toBe(false);
      expect(body.method).toBe('eth_blockNumber');
      return new Response(JSON.stringify({ jsonrpc: '2.0', id: body.id, result: '0x10' }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await probeRpcEndpoint({
      id: 'http:test', chainId: 56, kind: 'http', source: 'configured', label: 'Test HTTP',
      url: 'https://example-rpc.test', batchSupported: true,
    }, { sampleCount: 4, intervalMs: 0 });

    expect(result.successCount).toBe(4);
    expect(result.latestBlockNumber).toBe(16n);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('excludes WSS connection setup time from message RTT and reuses one socket', async () => {
    vi.useFakeTimers();
    const sockets: FakeWebSocket[] = [];
    class FakeWebSocket {
      static readonly CONNECTING = 0;
      static readonly OPEN = 1;
      static readonly CLOSING = 2;
      static readonly CLOSED = 3;
      readyState = FakeWebSocket.CONNECTING;
      onopen: (() => void) | null = null;
      onmessage: ((event: { data: string }) => void) | null = null;
      onerror: (() => void) | null = null;
      onclose: ((event: { code: number }) => void) | null = null;
      readonly send = vi.fn((body: string) => {
        const request = JSON.parse(body) as { id: number };
        setTimeout(() => this.onmessage?.({ data: JSON.stringify({ id: request.id, result: '0x20' }) }), 25);
      });
      readonly close = vi.fn(() => { this.readyState = FakeWebSocket.CLOSED; });
      constructor(readonly url: string) { sockets.push(this); }
      emitOpen(): void { this.readyState = FakeWebSocket.OPEN; this.onopen?.(); }
    }
    vi.stubGlobal('WebSocket', FakeWebSocket);

    const promise = probeRpcEndpoint({
      id: 'wss:test', chainId: 56, kind: 'wss', source: 'configured', label: 'Test WSS',
      url: 'wss://example-rpc.test', batchSupported: false,
    }, { sampleCount: 4, intervalMs: 0, timeoutMs: 1_200 });
    await vi.advanceTimersByTimeAsync(1_000);
    sockets[0]?.emitOpen();
    await vi.advanceTimersByTimeAsync(100);
    const result = await promise;

    expect(sockets).toHaveLength(1);
    expect(sockets[0]?.send).toHaveBeenCalledTimes(4);
    expect(result.successCount).toBe(4);
    expect(result.medianRttMs).toBe(25);
  });
});
