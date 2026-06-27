import { afterEach, describe, expect, it, vi } from 'vitest';
import { getNodeRealRpcUrl } from '../../src/domains/rpc/nodereal';
import { clearRpcSelectionForTests, probeRpcEndpoint } from '../../src/domains/rpc/rpc-selector';

describe('rpc configuration', () => {
  afterEach(() => {
    clearRpcSelectionForTests();
    vi.doUnmock('../../src/config/node');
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

  it('merges source-configured node endpoints with public node endpoints and ignores RPC env overrides', async () => {
    vi.resetModules();
    vi.doMock('../../src/config/node', () => ({
      getRpcNodeConfig: () => ({
        nodeReal: [
          { key: 'http-only', transports: ['http'] },
          { key: 'wss-only', transports: ['wss'] },
          { key: 'both', transports: ['http', 'wss'] },
        ],
        publicHttpUrls: ['https://public-rpc.test'],
        publicWssUrls: ['wss://public-rpc.test'],
        httpUrls: ['https://config-rpc.test'],
        wssUrls: ['wss://config-rpc.test'],
      }),
    }));
    vi.stubEnv('VITE_BSC_NODEREAL_KEYS', 'env-key');
    vi.stubEnv('VITE_BSC_RPC_HTTP_URLS', 'https://env-rpc.test');
    vi.stubEnv('VITE_BSC_RPC_WSS_URLS', 'wss://env-rpc.test');
    const { getConfiguredRpcEndpoints: getConfiguredRpcEndpointsWithMock } = await import('../../src/domains/rpc/rpc-config');

    const endpoints = getConfiguredRpcEndpointsWithMock(56);

    expect(endpoints.some((endpoint) => endpoint.url === 'https://bsc-mainnet.nodereal.io/v1/http-only')).toBe(true);
    expect(endpoints.some((endpoint) => endpoint.url === 'wss://bsc-mainnet.nodereal.io/ws/v1/http-only')).toBe(false);
    expect(endpoints.some((endpoint) => endpoint.url === 'https://bsc-mainnet.nodereal.io/v1/wss-only')).toBe(false);
    expect(endpoints.some((endpoint) => endpoint.url === 'wss://bsc-mainnet.nodereal.io/ws/v1/wss-only')).toBe(true);
    expect(endpoints.some((endpoint) => endpoint.url === 'https://bsc-mainnet.nodereal.io/v1/both')).toBe(true);
    expect(endpoints.some((endpoint) => endpoint.url === 'wss://bsc-mainnet.nodereal.io/ws/v1/both')).toBe(true);
    expect(endpoints).toEqual(expect.arrayContaining([
      expect.objectContaining({ source: 'public', kind: 'http', url: 'https://public-rpc.test' }),
      expect.objectContaining({ source: 'public', kind: 'wss', url: 'wss://public-rpc.test' }),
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
  });

  it('probes injected wallet provider without requesting accounts', async () => {
    const request = vi.fn(async ({ method }: { method: string }) => {
      if (method === 'eth_chainId') return '0x38';
      if (method === 'eth_blockNumber') return '0x20';
      throw new Error(method);
    });

    const result = await probeRpcEndpoint({
      id: 'injected:test',
      chainId: 56,
      kind: 'injected',
      source: 'injected',
      label: 'Injected',
      provider: { request },
    }, 56);

    expect(result.ok).toBe(true);
    expect(result.blockNumber).toBe(32n);
    expect(request).not.toHaveBeenCalledWith(expect.objectContaining({ method: 'eth_requestAccounts' }));
  });
});
