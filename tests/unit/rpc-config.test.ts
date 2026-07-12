import { afterEach, describe, expect, it, vi } from 'vitest';
import { getNodeRealRpcUrl } from '../../src/ecosystems/evm/domains/rpc/nodereal';
import { clearRpcSelectionForTests, probeRpcEndpoint } from '../../src/ecosystems/evm/domains/rpc/rpc-selector';

describe('rpc configuration', () => {
  afterEach(() => {
    clearRpcSelectionForTests();
    vi.useRealTimers();
    vi.doUnmock('../../src/ecosystems/evm/config/node');
    vi.resetModules();
    vi.unstubAllEnvs();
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

  it('merges source-configured node endpoints and ignores RPC env overrides', async () => {
    vi.resetModules();
    vi.doMock('../../src/ecosystems/evm/config/node', () => ({
      getRpcNodeConfig: () => ({
        nodeReal: [
          { key: 'http-only', transports: ['http'] },
          { key: 'wss-only', transports: ['wss'] },
          { key: 'both', transports: ['http', 'wss'] },
        ],
        httpUrls: ['https://public-rpc.test', 'https://config-rpc.test'],
        wssUrls: ['wss://public-rpc.test', 'wss://config-rpc.test'],
      }),
    }));
    vi.stubEnv('VITE_BSC_NODEREAL_KEYS', 'env-key');
    vi.stubEnv('VITE_BSC_RPC_HTTP_URLS', 'https://env-rpc.test');
    vi.stubEnv('VITE_BSC_RPC_WSS_URLS', 'wss://env-rpc.test');
    const { getConfiguredRpcEndpoints: getConfiguredRpcEndpointsWithMock } = await import('../../src/ecosystems/evm/domains/rpc/rpc-config');

    const endpoints = getConfiguredRpcEndpointsWithMock(56);

    expect(endpoints.some((endpoint) => endpoint.url === 'https://bsc-mainnet.nodereal.io/v1/http-only')).toBe(true);
    expect(endpoints.some((endpoint) => endpoint.url === 'wss://bsc-mainnet.nodereal.io/ws/v1/http-only')).toBe(false);
    expect(endpoints.some((endpoint) => endpoint.url === 'https://bsc-mainnet.nodereal.io/v1/wss-only')).toBe(false);
    expect(endpoints.some((endpoint) => endpoint.url === 'wss://bsc-mainnet.nodereal.io/ws/v1/wss-only')).toBe(true);
    expect(endpoints.some((endpoint) => endpoint.url === 'https://bsc-mainnet.nodereal.io/v1/both')).toBe(true);
    expect(endpoints.some((endpoint) => endpoint.url === 'wss://bsc-mainnet.nodereal.io/ws/v1/both')).toBe(true);
    expect(endpoints).toEqual(expect.arrayContaining([
      expect.objectContaining({ source: 'configured', kind: 'http', url: 'https://public-rpc.test' }),
      expect.objectContaining({ source: 'configured', kind: 'wss', url: 'wss://public-rpc.test' }),
    ]));
    expect(endpoints.some((endpoint) => endpoint.url === 'https://config-rpc.test')).toBe(true);
    expect(endpoints.some((endpoint) => endpoint.url === 'wss://config-rpc.test')).toBe(true);
    expect(endpoints.some((endpoint) => endpoint.url === 'https://bsc-mainnet.nodereal.io/v1/env-key')).toBe(false);
    expect(endpoints.some((endpoint) => endpoint.url === 'https://env-rpc.test')).toBe(false);
    expect(endpoints.some((endpoint) => endpoint.url === 'wss://env-rpc.test')).toBe(false);
    expect(endpoints.some((endpoint) => endpoint.url === 'https://bsc-dataseed.binance.org')).toBe(false);
  });

  it('probes HTTP endpoints with chain and block JSON-RPC calls', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify([
          { id: 1, result: '0x38' },
          { id: 2, result: '0x10' },
        ]), { status: 200 }),
      ),
    );

    const result = await probeRpcEndpoint({
      id: 'http:test',
      chainId: 56,
      kind: 'http',
      source: 'configured',
      label: 'Test HTTP',
      url: 'https://example-rpc.test',
    }, 56);

    expect(result.ok).toBe(true);
    expect(result.blockNumber).toBe(16n);
    expect(result.endpoint.batchSupported).toBe(true);
  });

  it('keeps an HTTP endpoint usable when JSON-RPC batch is unsupported', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        id: null,
        error: { code: -32600, message: 'batch requests are not supported' },
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 1, result: '0x38' }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await probeRpcEndpoint({
      id: 'http:no-batch',
      chainId: 56,
      kind: 'http',
      source: 'configured',
      label: 'No Batch HTTP',
      url: 'https://example-rpc.test',
    }, 56);

    expect(result.ok).toBe(true);
    expect(result.endpoint.batchSupported).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('waits for a clean WSS close handshake before accepting the probe', async () => {
    vi.useFakeTimers();
    const sockets: FakeWebSocket[] = [];
    class FakeWebSocket {
      static readonly CONNECTING = 0;
      static readonly OPEN = 1;
      static readonly CLOSING = 2;
      static readonly CLOSED = 3;

      readonly send = vi.fn();
      readonly close = vi.fn((code?: number, reason?: string) => {
        void code;
        void reason;
        this.readyState = FakeWebSocket.CLOSING;
      });
      readyState = FakeWebSocket.CONNECTING;
      onopen: (() => void) | null = null;
      onmessage: ((event: { data: string }) => void) | null = null;
      onerror: (() => void) | null = null;
      onclose: ((event: { code: number; reason: string; wasClean: boolean }) => void) | null = null;

      constructor(readonly url: string) {
        sockets.push(this);
      }

      emitOpen(): void {
        this.readyState = FakeWebSocket.OPEN;
        this.onopen?.();
      }

      emitMessage(data: string): void {
        this.onmessage?.({ data });
      }

      emitClose(code = 1000, reason = ''): void {
        this.readyState = FakeWebSocket.CLOSED;
        this.onclose?.({ code, reason, wasClean: code === 1000 });
      }
    }
    vi.stubGlobal('WebSocket', FakeWebSocket);

    let settled = false;
    const resultPromise = probeRpcEndpoint({
      id: 'wss:test',
      chainId: 56,
      kind: 'wss',
      source: 'configured',
      label: 'Test WSS',
      url: 'wss://example-rpc.test',
    }, 56).then((result) => {
      settled = true;
      return result;
    });
    const [socket] = sockets;

    socket.emitOpen();
    socket.emitMessage(JSON.stringify({ id: 1, result: '0x38' }));
    await Promise.resolve();

    expect(socket.close).toHaveBeenCalledOnce();
    expect(socket.close).toHaveBeenCalledWith(1000, 'probe complete');
    expect(settled).toBe(false);

    socket.emitClose();
    await expect(resultPromise).resolves.toMatchObject({ ok: true });
    expect(socket.close).toHaveBeenCalledOnce();
  });

  it('actively closes a WSS socket when the probe times out', async () => {
    vi.useFakeTimers();
    const sockets: FakeWebSocket[] = [];
    class FakeWebSocket {
      static readonly CONNECTING = 0;
      static readonly OPEN = 1;
      static readonly CLOSING = 2;
      static readonly CLOSED = 3;

      readonly send = vi.fn();
      readonly close = vi.fn((code?: number, reason?: string) => {
        void code;
        void reason;
        this.readyState = FakeWebSocket.CLOSING;
      });
      readyState = FakeWebSocket.CONNECTING;
      onopen: (() => void) | null = null;
      onmessage: ((event: { data: string }) => void) | null = null;
      onerror: (() => void) | null = null;
      onclose: ((event: { code: number; reason: string; wasClean: boolean }) => void) | null = null;

      constructor(readonly url: string) {
        sockets.push(this);
      }

      emitOpen(): void {
        this.readyState = FakeWebSocket.OPEN;
        this.onopen?.();
      }
    }
    vi.stubGlobal('WebSocket', FakeWebSocket);

    const resultPromise = probeRpcEndpoint({
      id: 'wss:timeout',
      chainId: 56,
      kind: 'wss',
      source: 'configured',
      label: 'Timeout WSS',
      url: 'wss://example-rpc.test',
    }, 56);
    const [socket] = sockets;
    socket.emitOpen();

    await vi.advanceTimersByTimeAsync(1_200);

    await expect(resultPromise).resolves.toMatchObject({
      ok: false,
      error: 'WebSocket probe timeout',
    });
    expect(socket.close).toHaveBeenCalledOnce();
    expect(socket.close).toHaveBeenCalledWith(1000, 'probe timeout');
  });

});
