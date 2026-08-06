import { describe, expect, it, vi } from 'vitest';
import {
  addVerifiedNode,
  buildConfiguredNodeId,
  createEmptyInternalRpcNodeData,
  ensureInternalRpcChain,
  mergeRpcNodeData,
  normalizeConfiguredHttpUrl,
  normalizeConfiguredWssUrl,
  normalizeVerificationOrigin,
  normalizeRpcNodeIds,
  parseChainId,
  parseConfiguredTransport,
  parseDefaultYesConfirmation,
  parseNodeUsage,
  parseProbeIntervalMs,
  parseTransportSelection,
  probeHttpNode,
  validateRpcNodeData,
  verifyNodeCandidate,
} from '../../scripts/lib/rpc-node-config.mjs';
import { buildInternalRpcLeakNeedles, findInternalRpcLeaks } from '../../scripts/lib/internal-rpc-leak.mjs';

function fixture() {
  return {
    schemaVersion: 2,
    revision: 1,
    chains: {
      56: { probeIntervalMs: 450, httpNodes: [], wssNodes: [] },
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
    expect(parseProbeIntervalMs('100')).toBe(100);
    expect(() => parseProbeIntervalMs('0')).toThrow('正整数');
    expect(() => parseProbeIntervalMs('1.5')).toThrow('正整数');
    expect(() => parseTransportSelection('3')).toThrow('非法 transport');
    expect(parseNodeUsage('1')).toBe('public');
    expect(parseNodeUsage('internal')).toBe('internal');
    expect(() => parseNodeUsage('3')).toThrow('非法节点用途');
    expect(parseDefaultYesConfirmation('')).toBe(true);
    expect(parseDefaultYesConfirmation('Y')).toBe(true);
    expect(parseDefaultYesConfirmation('yes')).toBe(true);
    expect(parseDefaultYesConfirmation('n')).toBe(false);
    expect(parseDefaultYesConfirmation('no')).toBe(false);
    expect(() => parseDefaultYesConfirmation('maybe')).toThrow('y 或 n');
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

  it('validates a verification-only Origin without allowing paths or credentials', () => {
    expect(normalizeVerificationOrigin(' https://app.example/ ')).toBe('https://app.example');
    expect(normalizeVerificationOrigin('http://localhost:3000')).toBe('http://localhost:3000');
    expect(normalizeVerificationOrigin('')).toBeUndefined();
    expect(() => normalizeVerificationOrigin('https://app.example/path')).toThrow('只能包含');
    expect(() => normalizeVerificationOrigin('http://app.example')).toThrow('https://');
  });

  it('builds deterministic readable IDs without exposing credential-like URL tails', () => {
    expect(buildConfiguredNodeId(56, 'http', 'https://fast.bsc-rpc.com')).toBe('h56-fast');
    expect(buildConfiguredNodeId(56, 'http', 'https://bsc-dataseed.bnbchain.org')).toBe(
      'h56-bsc-dataseed',
    );
    expect(buildConfiguredNodeId(56, 'http', 'https://rpc.muskswap.club/bsc')).toBe(
      'h56-bsc',
    );
    expect(buildConfiguredNodeId(56, 'wss', 'wss://bsc.quiknode.pro/1234567890abcdef1234567890abcdef')).toBe(
      's56-cdef',
    );
    expect(buildConfiguredNodeId(56, 'wss', 'wss://bsc.quiknode.pro/1234567890abcdef1234567890abcdef'))
      .not.toContain('1234567890abcdef');
  });

  it('adds verified HTTP and WSS records with disabled defaulting to false', () => {
    const data = fixture();
    addVerifiedNode(data, { type: 'http', chainId: 56, url: 'https://rpc.example', batchSupported: true });
    addVerifiedNode(data, { type: 'wss', chainId: 56, url: 'wss://rpc.example', disabled: true });
    expect(data.revision).toBe(3);
    expect(data.chains[56].httpNodes[0]).toMatchObject({ verifiedChainId: 56, batchSupported: true, disabled: false });
    expect(data.chains[56].wssNodes[0]).toMatchObject({ verifiedChainId: 56, url: 'wss://rpc.example', disabled: true });
    expect(data.chains[56].httpNodes[0].id).toBe('h56-rpc');
    expect(data.chains[56].wssNodes[0].id).toBe('s56-rpc');
    expect(() => addVerifiedNode(data, { type: 'http', chainId: 56, url: 'https://rpc.example', batchSupported: true })).toThrow('已存在');
    expect(() => addVerifiedNode(data, { type: 'wss', chainId: 56, url: 'wss://rpc.example' })).toThrow('已存在');
    expect(validateRpcNodeData(data)).toBe(data);
  });

  it('atomically bootstraps a missing public chain with its first verified node', () => {
    const data = createEmptyInternalRpcNodeData();
    addVerifiedNode(
      data,
      { type: 'http', chainId: 4663, url: 'https://rpc.example', batchSupported: true },
      { probeIntervalMs: 100 },
    );

    expect(data.revision).toBe(2);
    expect(data.chains[4663]).toEqual({
      probeIntervalMs: 100,
      httpNodes: [{
        id: 'h4663-rpc',
        url: 'https://rpc.example',
        verifiedChainId: 4663,
        batchSupported: true,
        disabled: false,
      }],
      wssNodes: [],
    });
  });

  it('requires the bootstrap interval only for a missing public chain', () => {
    const missingChainData = createEmptyInternalRpcNodeData();
    expect(() => addVerifiedNode(missingChainData, {
      type: 'http',
      chainId: 4663,
      url: 'https://rpc.example',
      batchSupported: true,
    })).toThrow('必须提供 probeIntervalMs');
    expect(missingChainData.chains).toEqual({});
    expect(() => addVerifiedNode(
      missingChainData,
      { type: 'http', chainId: 4663, url: 'https://rpc.example', batchSupported: true },
      { probeIntervalMs: 0 },
    )).toThrow('probeIntervalMs 必须是正整数');
    expect(missingChainData.chains).toEqual({});

    const existingChainData = fixture();
    expect(() => addVerifiedNode(
      existingChainData,
      { type: 'http', chainId: 56, url: 'https://rpc.example', batchSupported: true },
      { probeIntervalMs: 100 },
    )).toThrow('不能通过添加节点修改 probeIntervalMs');
    expect(existingChainData).toEqual(fixture());
  });

  it('normalizes legacy IDs once and increments the config revision', () => {
    const data = fixture();
    data.chains[56].httpNodes.push({
      id: '56-http-random',
      url: 'https://rpc.muskswap.club/bsc',
      verifiedChainId: 56,
      batchSupported: true,
      disabled: false,
    });
    data.chains[56].wssNodes.push({
      id: '56-wss-random',
      url: 'wss://rpc.example/ws',
      verifiedChainId: 56,
      disabled: false,
    });

    expect(normalizeRpcNodeIds(data)).toBe(true);
    expect(data.revision).toBe(2);
    expect(data.chains[56].httpNodes[0].id).toBe('h56-bsc');
    expect(data.chains[56].wssNodes[0].id).toBe('s56-ws');
    expect(normalizeRpcNodeIds(data)).toBe(false);
    expect(data.revision).toBe(2);
  });

  it('adds a short numeric suffix when compact IDs collide', () => {
    const data = fixture();
    addVerifiedNode(data, {
      type: 'http',
      chainId: 56,
      url: 'https://bsc.publicnode.com',
      batchSupported: true,
    });
    addVerifiedNode(data, {
      type: 'http',
      chainId: 56,
      url: 'https://rpc.muskswap.club/bsc',
      batchSupported: true,
    });

    expect(data.chains[56].httpNodes.map((node) => node.id)).toEqual(['h56-bsc', 'h56-bsc-2']);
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
    addVerifiedNode(internalData, { type: 'http', chainId: 56, url: 'https://internal.example/private-node-key', batchSupported: true });
    const [httpNode] = internalData.chains[56].httpNodes;
    const [wssNode] = internalData.chains[56].wssNodes;
    const needles = buildInternalRpcLeakNeedles(internalData);
    expect(needles.map((needle) => needle.value)).toContain('https://internal.example/private-node-key');
    expect(needles.map((needle) => needle.value)).toContain('wss://internal.example/private');
    const hits = findInternalRpcLeaks([
      { file: 'assets/app.js', content: `const http="${httpNode.url}"; const wss="${wssNode.url}"` },
    ], internalData);
    expect(hits).toEqual([
      { file: 'assets/app.js', nodeId: httpNode.id },
      { file: 'assets/app.js', nodeId: wssNode.id },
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

    await expect(probeHttpNode('https://rpc.example', 56, {
      verificationOrigin: 'https://app.example',
    })).resolves.toEqual({ batchSupported: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenNthCalledWith(1, 'https://rpc.example', expect.objectContaining({
      headers: expect.objectContaining({ origin: 'https://app.example' }),
    }));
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
