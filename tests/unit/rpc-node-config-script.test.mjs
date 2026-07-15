import { describe, expect, it, vi } from 'vitest';
import {
  addVerifiedNode,
  getNodeRealUrl,
  normalizeConfiguredHttpUrl,
  parseChainId,
  parseTransportSelection,
  probeHttpNode,
  redactKey,
  validateRpcNodeData,
} from '../../scripts/lib/rpc-node-config.mjs';

function fixture() {
  return {
    schemaVersion: 1,
    revision: 1,
    chains: {
      56: { probeIntervalMs: 450, nodeReal: [], httpNodes: [] },
    },
  };
}

describe('RPC node config script', () => {
  it('parses chain and multi-select transports', () => {
    expect(parseChainId('56')).toBe(56);
    expect(parseTransportSelection('1, 2')).toEqual(['http', 'wss']);
    expect(parseTransportSelection('wss,http,wss')).toEqual(['wss', 'http']);
    expect(() => parseChainId('0')).toThrow('正整数');
    expect(() => parseTransportSelection('3')).toThrow('非法 transport');
  });

  it('validates and normalizes configured HTTP URLs', () => {
    expect(normalizeConfiguredHttpUrl('https://rpc.example/')).toBe('https://rpc.example');
    expect(normalizeConfiguredHttpUrl('http://localhost:8545/')).toBe('http://localhost:8545');
    expect(() => normalizeConfiguredHttpUrl('http://rpc.example')).toThrow('https://');
  });

  it('adds verified HTTP and NodeReal records with unique opaque IDs', () => {
    const data = fixture();
    addVerifiedNode(data, { type: 'http', chainId: 56, url: 'https://rpc.example', batchSupported: true });
    addVerifiedNode(data, {
      type: 'nodereal', chainId: 56, key: 'secret-key', transports: ['http', 'wss'], httpBatchSupported: false,
    });
    expect(data.revision).toBe(3);
    expect(data.chains[56].httpNodes[0]).toMatchObject({ verifiedChainId: 56, batchSupported: true });
    expect(data.chains[56].nodeReal[0]).toMatchObject({ verifiedChainId: 56, transports: ['http', 'wss'], httpBatchSupported: false });
    expect(data.chains[56].nodeReal[0].id).not.toContain('secret-key');
    expect(() => addVerifiedNode(data, { type: 'http', chainId: 56, url: 'https://rpc.example', batchSupported: true })).toThrow('已存在');
    expect(validateRpcNodeData(data)).toBe(data);
  });

  it('builds only supported NodeReal chain URLs and redacts keys', () => {
    expect(getNodeRealUrl(56, 'abc', 'http')).toBe('https://bsc-mainnet.nodereal.io/v1/abc');
    expect(() => getNodeRealUrl(1, 'abc', 'http')).toThrow('暂不支持');
    expect(redactKey('1234567890abcdef')).toBe('1234****cdef');
  });

  it('checks chain ID separately and detects HTTP batch support', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 1, result: '0x38' }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify([
        { id: 11, result: '0x10' },
        { id: 12, result: '0x10' },
      ]), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(probeHttpNode('https://rpc.example', 56)).resolves.toEqual({ batchSupported: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    vi.unstubAllGlobals();
  });
});
