import { describe, expect, it, vi } from 'vitest';
import {
  addVerifiedNode,
  createEmptyInternalRpcNodeData,
  ensureInternalRpcChain,
  getNodeRealUrl,
  mergeRpcNodeData,
  normalizeConfiguredHttpUrl,
  parseChainId,
  parseNodeUsage,
  parseTransportSelection,
  probeHttpNode,
  redactKey,
  validateRpcNodeData,
} from '../../scripts/lib/rpc-node-config.mjs';
import { buildInternalRpcLeakNeedles, findInternalRpcLeaks } from '../../scripts/lib/internal-rpc-leak.mjs';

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
    expect(parseNodeUsage('1')).toBe('public');
    expect(parseNodeUsage('internal')).toBe('internal');
    expect(() => parseNodeUsage('3')).toThrow('非法节点用途');
  });

  it('validates and normalizes configured HTTP URLs', () => {
    expect(normalizeConfiguredHttpUrl('https://rpc.example/')).toBe('https://rpc.example');
    expect(normalizeConfiguredHttpUrl('  https://rpc.example/path  ')).toBe('https://rpc.example/path');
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

  it('merges internal nodes only into public chains and rejects cross-scope duplicates', () => {
    const publicData = fixture();
    addVerifiedNode(publicData, { type: 'http', chainId: 56, url: 'https://public.example', batchSupported: true });
    const internalData = ensureInternalRpcChain(createEmptyInternalRpcNodeData(), publicData, 56);
    addVerifiedNode(internalData, { type: 'http', chainId: 56, url: 'https://internal.example', batchSupported: false });

    const merged = mergeRpcNodeData(publicData, internalData);
    expect(merged.chains[56].httpNodes).toHaveLength(2);
    internalData.chains[56].httpNodes[0].url = 'https://public.example';
    expect(() => mergeRpcNodeData(publicData, internalData)).toThrow('重复 HTTP URL');
  });

  it('detects internal RPC values in production artifacts without exposing values in hit metadata', () => {
    const internalData = fixture();
    addVerifiedNode(internalData, {
      type: 'nodereal', chainId: 56, key: 'private-node-key', transports: ['wss'],
    });
    const [node] = internalData.chains[56].nodeReal;
    const needles = buildInternalRpcLeakNeedles(internalData);
    expect(needles.map((needle) => needle.value)).toContain('private-node-key');
    const hits = findInternalRpcLeaks([
      { file: 'assets/app.js', content: `const key="${node.key}"` },
    ], internalData);
    expect(hits).toEqual([{ file: 'assets/app.js', nodeId: node.id }]);
    expect(JSON.stringify(hits)).not.toContain('private-node-key');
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
