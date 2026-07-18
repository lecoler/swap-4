import { describe, expect, it, vi } from 'vitest';
import {
  addVerifiedNode,
  buildConfiguredNodeId,
  buildNodeRealNodeId,
  createEmptyInternalRpcNodeData,
  ensureInternalRpcChain,
  getNodeRealUrl,
  mergeRpcNodeData,
  normalizeConfiguredHttpUrl,
  normalizeConfiguredWssUrl,
  normalizeRpcNodeIds,
  parseChainId,
  parseConfiguredTransport,
  parseNodeUsage,
  parseTransportSelection,
  probeHttpNode,
  redactKey,
  validateRpcNodeData,
  verifyNodeCandidate,
} from '../../scripts/lib/rpc-node-config.mjs';
import { buildInternalRpcLeakNeedles, findInternalRpcLeaks } from '../../scripts/lib/internal-rpc-leak.mjs';

function fixture() {
  return {
    schemaVersion: 1,
    revision: 1,
    chains: {
      56: { probeIntervalMs: 450, nodeReal: [], httpNodes: [], wssNodes: [] },
    },
  };
}

describe('RPC node config script', () => {
  it('parses chain and multi-select transports', () => {
    expect(parseChainId('56')).toBe(56);
    expect(parseTransportSelection('1, 2')).toEqual(['http', 'wss']);
    expect(parseTransportSelection('wss,http,wss')).toEqual(['wss', 'http']);
    expect(parseConfiguredTransport('2')).toBe('wss');
    expect(() => parseConfiguredTransport('1,2')).toThrow('只能选择一个');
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

  it('validates and normalizes configured WSS URLs', () => {
    expect(normalizeConfiguredWssUrl('wss://rpc.example/')).toBe('wss://rpc.example');
    expect(normalizeConfiguredWssUrl('  wss://rpc.example/path  ')).toBe('wss://rpc.example/path');
    expect(normalizeConfiguredWssUrl('ws://localhost:8546/')).toBe('ws://localhost:8546');
    expect(() => normalizeConfiguredWssUrl('ws://rpc.example')).toThrow('wss://');
    expect(() => normalizeConfiguredWssUrl('https://rpc.example')).toThrow('wss://');
  });

  it('builds deterministic readable IDs without exposing credential-like URL tails', () => {
    expect(buildConfiguredNodeId(56, 'http', 'https://rpc.muskswap.club/bsc')).toBe(
      '56-http-muskswap-bsc-9717a9ea',
    );
    expect(buildConfiguredNodeId(56, 'wss', 'wss://bsc.quiknode.pro/1234567890abcdef1234567890abcdef')).toBe(
      '56-wss-quiknode-xcdef-hc342e9b9',
    );
    expect(buildNodeRealNodeId(56, 'secret-key')).toBe('56-nodereal-xtkey-h85dbe15d');
    expect(buildConfiguredNodeId(56, 'wss', 'wss://bsc.quiknode.pro/1234567890abcdef1234567890abcdef'))
      .not.toContain('1234567890abcdef');
    expect(buildNodeRealNodeId(56, 'secret-key')).not.toContain('secret-key');
  });

  it('adds verified HTTP, WSS and NodeReal records with deterministic readable IDs', () => {
    const data = fixture();
    addVerifiedNode(data, { type: 'http', chainId: 56, url: 'https://rpc.example', batchSupported: true });
    addVerifiedNode(data, { type: 'wss', chainId: 56, url: 'wss://rpc.example' });
    addVerifiedNode(data, {
      type: 'nodereal', chainId: 56, key: 'secret-key', transports: ['http', 'wss'], httpBatchSupported: false,
    });
    expect(data.revision).toBe(4);
    expect(data.chains[56].httpNodes[0]).toMatchObject({ verifiedChainId: 56, batchSupported: true });
    expect(data.chains[56].wssNodes[0]).toMatchObject({ verifiedChainId: 56, url: 'wss://rpc.example' });
    expect(data.chains[56].nodeReal[0]).toMatchObject({ verifiedChainId: 56, transports: ['http', 'wss'], httpBatchSupported: false });
    expect(data.chains[56].httpNodes[0].id).toMatch(/^56-http-rpc-rpc-/);
    expect(data.chains[56].wssNodes[0].id).toMatch(/^56-wss-rpc-rpc-/);
    expect(data.chains[56].nodeReal[0].id).toBe('56-nodereal-xtkey-h85dbe15d');
    expect(() => addVerifiedNode(data, { type: 'http', chainId: 56, url: 'https://rpc.example', batchSupported: true })).toThrow('已存在');
    expect(() => addVerifiedNode(data, { type: 'wss', chainId: 56, url: 'wss://rpc.example' })).toThrow('已存在');
    expect(validateRpcNodeData(data)).toBe(data);
  });

  it('normalizes legacy IDs once and increments the config revision', () => {
    const data = fixture();
    data.chains[56].httpNodes.push({
      id: '56-http-random',
      url: 'https://rpc.muskswap.club/bsc',
      verifiedChainId: 56,
      batchSupported: true,
    });
    data.chains[56].wssNodes.push({
      id: '56-wss-random',
      url: 'wss://rpc.example/ws',
      verifiedChainId: 56,
    });

    expect(normalizeRpcNodeIds(data)).toBe(true);
    expect(data.revision).toBe(2);
    expect(data.chains[56].httpNodes[0].id).toBe('56-http-muskswap-bsc-9717a9ea');
    expect(data.chains[56].wssNodes[0].id).toMatch(/^56-wss-rpc-ws-/);
    expect(normalizeRpcNodeIds(data)).toBe(false);
    expect(data.revision).toBe(2);
  });

  it('builds only supported NodeReal chain URLs and redacts keys', () => {
    expect(getNodeRealUrl(56, 'abc', 'http')).toBe('https://bsc-mainnet.nodereal.io/v1/abc');
    expect(() => getNodeRealUrl(1, 'abc', 'http')).toThrow('暂不支持');
    expect(redactKey('1234567890abcdef')).toBe('1234****cdef');
  });

  it('merges internal nodes only into public chains and rejects cross-scope duplicates', () => {
    const publicData = fixture();
    addVerifiedNode(publicData, { type: 'http', chainId: 56, url: 'https://public.example', batchSupported: true });
    addVerifiedNode(publicData, { type: 'wss', chainId: 56, url: 'wss://public.example' });
    const internalData = ensureInternalRpcChain(createEmptyInternalRpcNodeData(), publicData, 56);
    addVerifiedNode(internalData, { type: 'http', chainId: 56, url: 'https://internal.example', batchSupported: false });
    addVerifiedNode(internalData, { type: 'wss', chainId: 56, url: 'wss://internal.example' });

    const merged = mergeRpcNodeData(publicData, internalData);
    expect(merged.chains[56].httpNodes).toHaveLength(2);
    expect(merged.chains[56].wssNodes).toHaveLength(2);
    internalData.chains[56].httpNodes[0].url = 'https://public.example';
    expect(() => mergeRpcNodeData(publicData, internalData)).toThrow('重复 HTTP URL');
    internalData.chains[56].httpNodes[0].url = 'https://internal.example';
    internalData.chains[56].wssNodes[0].url = 'wss://public.example';
    expect(() => mergeRpcNodeData(publicData, internalData)).toThrow('重复 WSS URL');
  });

  it('detects internal RPC values in production artifacts without exposing values in hit metadata', () => {
    const internalData = fixture();
    addVerifiedNode(internalData, { type: 'wss', chainId: 56, url: 'wss://internal.example/private' });
    addVerifiedNode(internalData, {
      type: 'nodereal', chainId: 56, key: 'private-node-key', transports: ['wss'],
    });
    const [node] = internalData.chains[56].nodeReal;
    const [wssNode] = internalData.chains[56].wssNodes;
    const needles = buildInternalRpcLeakNeedles(internalData);
    expect(needles.map((needle) => needle.value)).toContain('private-node-key');
    expect(needles.map((needle) => needle.value)).toContain('wss://internal.example/private');
    const hits = findInternalRpcLeaks([
      { file: 'assets/app.js', content: `const key="${node.key}"; const wss="${wssNode.url}"` },
    ], internalData);
    expect(hits).toEqual([
      { file: 'assets/app.js', nodeId: wssNode.id },
      { file: 'assets/app.js', nodeId: node.id },
    ]);
    expect(JSON.stringify(hits)).not.toContain('private-node-key');
    expect(JSON.stringify(hits)).not.toContain('internal.example');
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

  it('checks custom WSS chain ID before accepting the node', async () => {
    class FakeWebSocket {
      static OPEN = 1;
      readyState = 0;
      listeners = new Map();
      constructor(url) {
        this.url = url;
        queueMicrotask(() => this.emit('open'));
      }
      addEventListener(type, listener) {
        this.listeners.set(type, listener);
      }
      send(body) {
        const request = JSON.parse(body);
        queueMicrotask(() => this.emit('message', { data: JSON.stringify({ id: request.id, result: '0x38' }) }));
      }
      close() {
        this.readyState = 3;
      }
      emit(type, event) {
        if (type === 'open') this.readyState = FakeWebSocket.OPEN;
        this.listeners.get(type)?.(event);
      }
    }
    vi.stubGlobal('WebSocket', FakeWebSocket);

    await expect(verifyNodeCandidate({
      type: 'wss',
      chainId: 56,
      url: ' wss://rpc.example/ws/ ',
    })).resolves.toEqual({ type: 'wss', chainId: 56, url: 'wss://rpc.example/ws' });

    vi.unstubAllGlobals();
  });
});
