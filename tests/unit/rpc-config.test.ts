import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearRpcSelectionForTests, probeRpcEndpoint } from '../../src/ecosystems/evm/domains/rpc/rpc-selector';

describe('rpc configuration', () => {
  afterEach(() => {
    clearRpcSelectionForTests();
    vi.useRealTimers();
    vi.doUnmock('../../src/ecosystems/evm/config/node');
    vi.resetModules();
    vi.unstubAllGlobals();
  });

  it('keeps verified Base nodes in the requested priority order', async () => {
    const { getRpcNodeConfig, getRpcProbeIntervalMs } = await import('../../src/ecosystems/evm/config/node');
    const config = getRpcNodeConfig(8453);

    expect(getRpcProbeIntervalMs(8453)).toBe(2000);
    expect(config.httpNodes.map((node) => ({
      id: node.id,
      verifiedChainId: node.verifiedChainId,
      batchSupported: node.batchSupported,
      disabled: node.disabled,
    }))).toEqual([
      { id: 'h8453-base-rpc', verifiedChainId: 8453, batchSupported: true, disabled: false },
      { id: 'h8453-mainnet', verifiedChainId: 8453, batchSupported: true, disabled: false },
      { id: 'h8453-1500', verifiedChainId: 8453, batchSupported: true, disabled: false },
    ]);
  });

  it('keeps verified Ethereum nodes and the block-time probe interval', async () => {
    const { getRpcNodeConfig, getRpcProbeIntervalMs } = await import('../../src/ecosystems/evm/config/node');
    const config = getRpcNodeConfig(1);

    expect(getRpcProbeIntervalMs(1)).toBe(12_000);
    expect(config.httpNodes.map((node) => ({
      url: node.url,
      verifiedChainId: node.verifiedChainId,
      batchSupported: node.batchSupported,
      disabled: node.disabled,
    }))).toEqual([
      {
        url: 'https://flashy-skilled-meadow.ethereum-mainnet.quiknode.pro/c5112604fbf872cf4dc870b55c85aa64441a84da',
        verifiedChainId: 1,
        batchSupported: true,
        disabled: false,
      },
      {
        url: 'https://ethereum-rpc.publicnode.com',
        verifiedChainId: 1,
        batchSupported: true,
        disabled: false,
      },
      {
        url: 'https://eth.drpc.org',
        verifiedChainId: 1,
        batchSupported: true,
        disabled: false,
      },
      {
        url: 'https://eth-mainnet.g.alchemy.com/public',
        verifiedChainId: 1,
        batchSupported: true,
        disabled: false,
      },
    ]);
  });

  it('keeps the current active Arbitrum HTTP and WSS nodes in priority order', async () => {
    const { getRpcNodeConfig, getRpcProbeIntervalMs } = await import('../../src/ecosystems/evm/config/node');
    const config = getRpcNodeConfig(42161);

    expect(getRpcProbeIntervalMs(42161)).toBe(250);
    expect(config.httpNodes.map((node) => ({
      url: node.url,
      verifiedChainId: node.verifiedChainId,
      batchSupported: node.batchSupported,
      disabled: node.disabled,
    }))).toEqual([
      {
        url: 'https://open-platform.nodereal.io/1511301e49674c9e80120aa432c15eca/arbitrum-nitro',
        verifiedChainId: 42161,
        batchSupported: false,
        disabled: false,
      },
      {
        url: 'https://arb1.arbitrum.io/rpc',
        verifiedChainId: 42161,
        batchSupported: true,
        disabled: false,
      },
    ]);
    expect(config.wssNodes).toEqual([
      {
        id: 's42161-arbitrum',
        url: 'wss://arbitrum.drpc.org',
        verifiedChainId: 42161,
        disabled: false,
      },
    ]);
  });

  it('keeps the three verified PGP HTTP nodes in priority order', async () => {
    const { getRpcNodeConfig, getRpcProbeIntervalMs } = await import('../../src/ecosystems/evm/config/node');
    const config = getRpcNodeConfig(860621);

    expect(getRpcProbeIntervalMs(860621)).toBe(3_000);
    expect(config.httpNodes.map((node) => ({
      id: node.id,
      url: node.url,
      verifiedChainId: node.verifiedChainId,
      batchSupported: node.batchSupported,
      disabled: node.disabled,
    }))).toEqual([
      {
        id: 'h860621-pgpnode',
        url: 'https://pgpnode.pgachain.org',
        verifiedChainId: 860621,
        batchSupported: true,
        disabled: false,
      },
      {
        id: 'h860621-pg',
        url: 'https://api.elastos.io/pg',
        verifiedChainId: 860621,
        batchSupported: true,
        disabled: false,
      },
      {
        id: 'h860621-newpgp',
        url: 'https://newpgp.battlechicken.cn',
        verifiedChainId: 860621,
        batchSupported: true,
        disabled: false,
      },
    ]);
    expect(config.wssNodes).toEqual([]);
  });

  it('keeps the four verified X Layer HTTP nodes in priority order', async () => {
    const { getRpcNodeConfig, getRpcProbeIntervalMs } = await import('../../src/ecosystems/evm/config/node');
    const config = getRpcNodeConfig(196);

    expect(getRpcProbeIntervalMs(196)).toBe(1_000);
    expect(config.httpNodes.map((node) => ({
      id: node.id,
      verifiedChainId: node.verifiedChainId,
      batchSupported: node.batchSupported,
      disabled: node.disabled,
    }))).toEqual([
      { id: 'h196-eb6b', verifiedChainId: 196, batchSupported: true, disabled: false },
      { id: 'h196-rpc', verifiedChainId: 196, batchSupported: true, disabled: false },
      { id: 'h196-1c4c', verifiedChainId: 196, batchSupported: true, disabled: false },
      { id: 'h196-xlayerrpc', verifiedChainId: 196, batchSupported: true, disabled: false },
    ]);
    expect(config.wssNodes).toEqual([]);
  });

  it('keeps the verified Robinhood HTTP and WSS nodes in priority order', async () => {
    const { getRpcNodeConfig, getRpcProbeIntervalMs } = await import('../../src/ecosystems/evm/config/node');
    const config = getRpcNodeConfig(4663);

    expect(getRpcProbeIntervalMs(4663)).toBe(100);
    expect(config.httpNodes.map((node) => ({
      id: node.id,
      verifiedChainId: node.verifiedChainId,
      batchSupported: node.batchSupported,
      disabled: node.disabled,
    }))).toEqual([
      { id: 'h4663-rpc', verifiedChainId: 4663, batchSupported: true, disabled: false },
      { id: 'h4663-rorpc1', verifiedChainId: 4663, batchSupported: true, disabled: false },
    ]);
    expect(config.wssNodes!.map((node) => ({
      id: node.id,
      verifiedChainId: node.verifiedChainId,
      disabled: node.disabled,
    }))).toEqual([
      { id: 's4663-rows1', verifiedChainId: 4663, disabled: false },
    ]);
  });

  it('builds configured endpoints and excludes disabled HTTP/WSS nodes', async () => {
    vi.resetModules();
    vi.doMock('../../src/ecosystems/evm/config/node', () => ({
      getRpcNodeConfig: () => ({
        probeIntervalMs: 450,
        httpNodes: [
          { id: 'public', url: 'https://public-rpc.test', verifiedChainId: 56, batchSupported: true, disabled: false },
          { id: 'disabled-http', url: 'https://disabled-rpc.test', verifiedChainId: 56, batchSupported: true, disabled: true },
        ],
        wssNodes: [
          { id: 'public-wss', url: 'wss://public-rpc.test', verifiedChainId: 56, disabled: false },
          { id: 'disabled-wss', url: 'wss://disabled-rpc.test', verifiedChainId: 56, disabled: true },
        ],
      }),
    }));
    const { getConfiguredRpcEndpoints } = await import('../../src/ecosystems/evm/domains/rpc/rpc-config');
    const endpoints = getConfiguredRpcEndpoints(56);

    expect(endpoints).toEqual([
      expect.objectContaining({ id: 'public', kind: 'http', url: 'https://public-rpc.test', batchSupported: true }),
      expect.objectContaining({ id: 'public-wss', kind: 'wss', url: 'wss://public-rpc.test', batchSupported: false }),
    ]);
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
    expect(result.latestBlockObservedAtMs).toEqual(expect.any(Number));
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
