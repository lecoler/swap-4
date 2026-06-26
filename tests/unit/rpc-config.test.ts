import { afterEach, describe, expect, it, vi } from 'vitest';
import { getNodeRealRpcUrl } from '../../src/domains/rpc/nodereal';
import { getConfiguredRpcEndpoints } from '../../src/domains/rpc/rpc-config';
import { clearRpcSelectionForTests, probeRpcEndpoint } from '../../src/domains/rpc/rpc-selector';

describe('rpc configuration', () => {
  afterEach(() => {
    clearRpcSelectionForTests();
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

  it('merges env endpoints with public chain endpoints', () => {
    vi.stubEnv('VITE_BSC_NODEREAL_KEYS', 'key-a,key-b');
    vi.stubEnv('VITE_BSC_RPC_HTTP_URLS', 'https://example-rpc.test');
    vi.stubEnv('VITE_BSC_RPC_WSS_URLS', 'wss://example-rpc.test');

    const endpoints = getConfiguredRpcEndpoints(56);

    expect(endpoints.some((endpoint) => endpoint.url === 'https://bsc-mainnet.nodereal.io/v1/key-a')).toBe(true);
    expect(endpoints.some((endpoint) => endpoint.url === 'wss://bsc-mainnet.nodereal.io/ws/v1/key-b')).toBe(true);
    expect(endpoints.some((endpoint) => endpoint.url === 'https://example-rpc.test')).toBe(true);
    expect(endpoints.some((endpoint) => endpoint.url === 'https://bsc-dataseed.binance.org')).toBe(true);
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
