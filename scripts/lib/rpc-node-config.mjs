import { createHash } from 'node:crypto';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

export const RPC_NODE_CONFIG_PATH = resolve(process.cwd(), 'src/ecosystems/evm/config/rpc-nodes.json');
export const INTERNAL_RPC_NODE_CONFIG_PATH = resolve(
  process.cwd(),
  'src/ecosystems/evm/config/rpc-nodes.internal.local.json',
);

const REQUEST_TIMEOUT_MS = 5_000;
const NODE_ID_FINGERPRINT_LENGTH = 8;
const NODE_ID_MARKER_LENGTH = 12;
const COMMON_SECOND_LEVEL_DOMAINS = new Set(['ac', 'co', 'com', 'edu', 'gov', 'net', 'org']);
const NODE_REAL_BUILDERS = new Map([
  [56, {
    http: (key) => `https://bsc-mainnet.nodereal.io/v1/${key}`,
    wss: (key) => `wss://bsc-mainnet.nodereal.io/ws/v1/${key}`,
  }],
]);

function isObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPositiveInteger(value) {
  return Number.isInteger(value) && value > 0;
}

function normalizeHttpUrl(value) {
  const parsed = new URL(value.trim());
  const isLocalHttp = parsed.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname);
  if (parsed.protocol !== 'https:' && !isLocalHttp) {
    throw new Error('HTTP RPC 必须使用 https://；仅 localhost 可使用 http://');
  }
  parsed.hash = '';
  if (parsed.pathname === '/') parsed.pathname = '';
  return parsed.toString().replace(/\/$/, '');
}

function normalizeWssUrl(value) {
  const parsed = new URL(value.trim());
  const isLocalWs = parsed.protocol === 'ws:' && ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname);
  if (parsed.protocol !== 'wss:' && !isLocalWs) {
    throw new Error('WSS RPC 必须使用 wss://；仅 localhost 可使用 ws://');
  }
  parsed.hash = '';
  if (parsed.pathname === '/') parsed.pathname = '';
  return parsed.toString().replace(/\/$/, '');
}

function configuredWssNodes(chain) {
  return Array.isArray(chain.wssNodes) ? chain.wssNodes : [];
}

function nodeIdSlug(value) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function nodeIdFingerprint(value) {
  return createHash('sha256').update(value).digest('hex').slice(0, NODE_ID_FINGERPRINT_LENGTH);
}

function nodeIdProvider(url) {
  const labels = url.hostname.toLowerCase().split('.').filter(Boolean);
  if (labels.length === 0) return 'endpoint';
  if (labels.length === 1) return nodeIdSlug(labels[0]) || 'endpoint';
  const last = labels.at(-1) ?? '';
  const secondLast = labels.at(-2) ?? '';
  const providerIndex = last.length === 2 && COMMON_SECOND_LEVEL_DOMAINS.has(secondLast) && labels.length >= 3
    ? labels.length - 3
    : labels.length - 2;
  return nodeIdSlug(labels[providerIndex] ?? '') || 'endpoint';
}

function nodeIdMarker(url) {
  const pathSegments = url.pathname.split('/').filter(Boolean);
  const rawMarker = pathSegments.at(-1) ?? url.hostname.split('.')[0] ?? '';
  const marker = nodeIdSlug(rawMarker);
  if (!marker) return 'rpc';
  // 长路径通常是 API Key；只暴露末 4 位用于人工识别，并附加不可逆指纹避免碰撞。
  if (marker.length > NODE_ID_MARKER_LENGTH) {
    return `x${marker.slice(-4)}-h${nodeIdFingerprint(url.toString())}`;
  }
  return marker.slice(-NODE_ID_MARKER_LENGTH);
}

export function buildConfiguredNodeId(chainId, transport, value) {
  const url = transport === 'http' ? normalizeHttpUrl(value) : normalizeWssUrl(value);
  const parsed = new URL(url);
  const marker = nodeIdMarker(parsed);
  const parts = [
    chainId,
    transport,
    nodeIdProvider(parsed),
    marker,
  ];
  if (!marker.includes('-h')) parts.push(nodeIdFingerprint(url));
  return parts.join('-');
}

export function buildNodeRealNodeId(chainId, key) {
  const normalizedKey = nodeIdSlug(key.trim()).replaceAll('-', '');
  const visibleTail = normalizedKey.slice(-4) || 'key';
  return `${chainId}-nodereal-x${visibleTail}-h${nodeIdFingerprint(key.trim())}`;
}

function assertUniqueIds(data) {
  const ids = new Set();
  for (const chain of Object.values(data.chains)) {
    for (const node of [...chain.nodeReal, ...chain.httpNodes, ...configuredWssNodes(chain)]) {
      if (ids.has(node.id)) throw new Error(`重复 RPC 节点 ID: ${node.id}`);
      ids.add(node.id);
    }
  }
}

export function validateRpcNodeData(data) {
  if (!isObject(data)) throw new Error('RPC 配置根节点必须是对象');
  if (data.schemaVersion !== 1) throw new Error(`不支持的 RPC 配置 schemaVersion: ${data.schemaVersion}`);
  if (!isPositiveInteger(data.revision)) throw new Error('RPC 配置 revision 必须是正整数');
  if (!isObject(data.chains)) throw new Error('RPC 配置 chains 必须是对象');

  for (const [chainKey, chain] of Object.entries(data.chains)) {
    const chainId = Number(chainKey);
    if (!isPositiveInteger(chainId)) throw new Error(`非法 Chain ID: ${chainKey}`);
    if (!isObject(chain)) throw new Error(`Chain ${chainId} 配置必须是对象`);
    if (!isPositiveInteger(chain.probeIntervalMs)) throw new Error(`Chain ${chainId} 缺少合法 probeIntervalMs`);
    if (
      !Array.isArray(chain.nodeReal)
      || !Array.isArray(chain.httpNodes)
      || (chain.wssNodes !== undefined && !Array.isArray(chain.wssNodes))
    ) {
      throw new Error(`Chain ${chainId} 节点列表必须是数组`);
    }

    const nodeRealKeys = new Set();
    for (const node of chain.nodeReal) {
      if (!isObject(node) || typeof node.id !== 'string' || !node.id.trim()) throw new Error(`Chain ${chainId} NodeReal 缺少 ID`);
      if (typeof node.key !== 'string' || !node.key.trim()) throw new Error(`Chain ${chainId} NodeReal 缺少 Key`);
      if (node.verifiedChainId !== chainId) throw new Error(`Node ${node.id} verifiedChainId 不匹配`);
      if (!Array.isArray(node.transports) || node.transports.length === 0) throw new Error(`Node ${node.id} 未配置 transport`);
      if (node.transports.some((transport) => transport !== 'http' && transport !== 'wss')) {
        throw new Error(`Node ${node.id} 包含非法 transport`);
      }
      if (new Set(node.transports).size !== node.transports.length) throw new Error(`Node ${node.id} transport 重复`);
      if (node.transports.includes('http') && typeof node.httpBatchSupported !== 'boolean') {
        throw new Error(`Node ${node.id} HTTP transport 缺少 httpBatchSupported`);
      }
      if (!node.transports.includes('http') && node.httpBatchSupported !== undefined) {
        throw new Error(`Node ${node.id} 非 HTTP 节点不应配置 httpBatchSupported`);
      }
      const normalizedKey = node.key.trim().toLowerCase();
      if (nodeRealKeys.has(normalizedKey)) throw new Error(`Chain ${chainId} 存在重复 NodeReal Key`);
      nodeRealKeys.add(normalizedKey);
    }

    const httpUrls = new Set();
    for (const node of chain.httpNodes) {
      if (!isObject(node) || typeof node.id !== 'string' || !node.id.trim()) throw new Error(`Chain ${chainId} HTTP 节点缺少 ID`);
      if (node.verifiedChainId !== chainId) throw new Error(`Node ${node.id} verifiedChainId 不匹配`);
      if (typeof node.batchSupported !== 'boolean') throw new Error(`Node ${node.id} 缺少 batchSupported`);
      const normalizedUrl = normalizeHttpUrl(String(node.url ?? ''));
      if (httpUrls.has(normalizedUrl.toLowerCase())) throw new Error(`Chain ${chainId} 存在重复 HTTP URL`);
      httpUrls.add(normalizedUrl.toLowerCase());
    }

    const wssUrls = new Set();
    for (const node of configuredWssNodes(chain)) {
      if (!isObject(node) || typeof node.id !== 'string' || !node.id.trim()) throw new Error(`Chain ${chainId} WSS 节点缺少 ID`);
      if (node.verifiedChainId !== chainId) throw new Error(`Node ${node.id} verifiedChainId 不匹配`);
      const normalizedUrl = normalizeWssUrl(String(node.url ?? ''));
      if (wssUrls.has(normalizedUrl.toLowerCase())) throw new Error(`Chain ${chainId} 存在重复 WSS URL`);
      wssUrls.add(normalizedUrl.toLowerCase());
    }
  }
  assertUniqueIds(data);
  return data;
}

function getRpcNodeConfigPath(scope) {
  if (scope === 'public') return RPC_NODE_CONFIG_PATH;
  if (scope === 'internal') return INTERNAL_RPC_NODE_CONFIG_PATH;
  throw new Error(`非法 RPC 配置用途: ${scope}`);
}

export function createEmptyInternalRpcNodeData() {
  return { schemaVersion: 1, revision: 1, chains: {} };
}

export async function readRpcNodeData({ scope = 'public', optional = false } = {}) {
  const configPath = getRpcNodeConfigPath(scope);
  try {
    const content = await readFile(configPath, 'utf8');
    return validateRpcNodeData(JSON.parse(content));
  } catch (error) {
    if (optional && error instanceof Error && 'code' in error && error.code === 'ENOENT') return undefined;
    throw error;
  }
}

export async function writeRpcNodeData(data, { scope = 'public' } = {}) {
  validateRpcNodeData(data);
  const configPath = getRpcNodeConfigPath(scope);
  const tempPath = `${configPath}.${process.pid}.tmp`;
  try {
    await writeFile(tempPath, `${JSON.stringify(data, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' });
    await rename(tempPath, configPath);
  } finally {
    await rm(tempPath, { force: true });
  }
}

export function ensureInternalRpcChain(internalData, publicData, chainId) {
  const chainKey = String(chainId);
  const publicChain = publicData.chains[chainKey];
  if (!publicChain) throw new Error(`Chain ${chainId} 尚未配置 probeIntervalMs`);
  if (!internalData.chains[chainKey]) {
    internalData.chains[chainKey] = {
      probeIntervalMs: publicChain.probeIntervalMs,
      nodeReal: [],
      httpNodes: [],
      wssNodes: [],
    };
  }
  return internalData;
}

export function mergeRpcNodeData(publicData, internalData) {
  validateRpcNodeData(publicData);
  validateRpcNodeData(internalData);
  if (publicData.schemaVersion !== internalData.schemaVersion) {
    throw new Error('公共与内部 RPC 配置 schemaVersion 不一致');
  }
  const chains = Object.fromEntries(Object.entries(publicData.chains).map(([chainId, chain]) => [chainId, {
    probeIntervalMs: chain.probeIntervalMs,
    nodeReal: [...chain.nodeReal],
    httpNodes: [...chain.httpNodes],
    wssNodes: [...configuredWssNodes(chain)],
  }]));
  for (const [chainId, internalChain] of Object.entries(internalData.chains)) {
    const publicChain = chains[chainId];
    if (!publicChain) throw new Error(`内部 RPC Chain ${chainId} 未在公共配置中定义`);
    if (publicChain.probeIntervalMs !== internalChain.probeIntervalMs) {
      throw new Error(`Chain ${chainId} 内部与公共 probeIntervalMs 不一致`);
    }
    publicChain.nodeReal.push(...internalChain.nodeReal);
    publicChain.httpNodes.push(...internalChain.httpNodes);
    publicChain.wssNodes.push(...configuredWssNodes(internalChain));
  }
  return validateRpcNodeData({
    schemaVersion: publicData.schemaVersion,
    revision: publicData.revision,
    chains,
  });
}

export function parseChainId(value) {
  const chainId = Number(value.trim());
  if (!isPositiveInteger(chainId)) throw new Error('Chain ID 必须是正整数');
  return chainId;
}

export function parseTransportSelection(value) {
  const selections = value.split(',').map((item) => item.trim()).filter(Boolean);
  const transports = [];
  for (const selection of selections) {
    const transport = selection === '1' || selection.toLowerCase() === 'http'
      ? 'http'
      : selection === '2' || selection.toLowerCase() === 'wss'
        ? 'wss'
        : null;
    if (!transport) throw new Error(`非法 transport 选项: ${selection}`);
    if (!transports.includes(transport)) transports.push(transport);
  }
  if (!transports.length) throw new Error('至少选择一个 transport');
  return transports;
}

export function parseConfiguredTransport(value) {
  const transports = parseTransportSelection(value);
  if (transports.length !== 1) throw new Error('普通节点只能选择一个 transport');
  return transports[0];
}

export function parseNodeUsage(value) {
  const normalized = value.trim().toLowerCase();
  if (normalized === '1' || normalized === 'public' || normalized === 'production') return 'public';
  if (normalized === '2' || normalized === 'internal' || normalized === 'development') return 'internal';
  throw new Error(`非法节点用途选项: ${value}`);
}

export function redactKey(key) {
  const trimmed = key.trim();
  if (trimmed.length <= 8) return '*'.repeat(trimmed.length);
  return `${trimmed.slice(0, 4)}****${trimmed.slice(-4)}`;
}

export function getNodeRealUrl(chainId, key, transport) {
  const builder = NODE_REAL_BUILDERS.get(chainId)?.[transport];
  if (!builder) throw new Error(`Chain ${chainId} 暂不支持 NodeReal ${transport.toUpperCase()} 地址生成`);
  return builder(key.trim());
}

async function fetchJsonRpc(url, body) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timeout);
  }
}

function parseHexInteger(value, label) {
  if (typeof value !== 'string' || !/^0x[0-9a-f]+$/i.test(value)) throw new Error(`${label} 返回值非法`);
  return BigInt(value);
}

export async function probeHttpNode(url, expectedChainId) {
  const chainResponse = await fetchJsonRpc(url, { jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] });
  const chainId = Number(parseHexInteger(chainResponse?.result, 'eth_chainId'));
  if (chainId !== expectedChainId) throw new Error(`Chain ID 不匹配，期望 ${expectedChainId}，实际 ${chainId}`);

  let batchSupported;
  try {
    const batchResponse = await fetchJsonRpc(url, [
      { jsonrpc: '2.0', id: 11, method: 'eth_blockNumber', params: [] },
      { jsonrpc: '2.0', id: 12, method: 'eth_blockNumber', params: [] },
    ]);
    if (!Array.isArray(batchResponse)) throw new Error('Batch 响应不是数组');
    const first = batchResponse.find((entry) => entry?.id === 11);
    const second = batchResponse.find((entry) => entry?.id === 12);
    parseHexInteger(first?.result, 'Batch #11');
    parseHexInteger(second?.result, 'Batch #12');
    batchSupported = true;
  } catch {
    batchSupported = false;
  }
  return { batchSupported };
}

export async function probeWssNode(url, expectedChainId) {
  if (typeof WebSocket === 'undefined') throw new Error('当前 Node.js 不支持 WebSocket，请使用项目要求的 Node.js 版本');
  return await new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    let settled = false;
    const finish = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      if (socket.readyState === WebSocket.OPEN) socket.close(1000, error ? 'verify failed' : 'verify complete');
      if (error) reject(error);
      else resolve(undefined);
    };
    const timeout = setTimeout(() => finish(new Error('WSS 校验超时')), REQUEST_TIMEOUT_MS);
    socket.addEventListener('open', () => {
      socket.send(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] }));
    }, { once: true });
    socket.addEventListener('message', (event) => {
      try {
        const payload = JSON.parse(String(event.data));
        if (payload?.id !== 1) return;
        const chainId = Number(parseHexInteger(payload.result, 'eth_chainId'));
        if (chainId !== expectedChainId) throw new Error(`Chain ID 不匹配，期望 ${expectedChainId}，实际 ${chainId}`);
        finish();
      } catch (error) {
        finish(error instanceof Error ? error : new Error(String(error)));
      }
    });
    socket.addEventListener('error', () => finish(new Error('WSS 连接失败')), { once: true });
  });
}

export async function verifyNodeCandidate(candidate) {
  if (candidate.type === 'http') {
    const url = normalizeHttpUrl(candidate.url);
    const { batchSupported } = await probeHttpNode(url, candidate.chainId);
    return { ...candidate, url, batchSupported };
  }

  if (candidate.type === 'wss') {
    const url = normalizeWssUrl(candidate.url);
    await probeWssNode(url, candidate.chainId);
    return { ...candidate, url };
  }

  if (candidate.type !== 'nodereal') throw new Error(`不支持的 RPC 节点类型: ${candidate.type}`);

  const key = candidate.key.trim();
  if (!key) throw new Error('NodeReal Key 不能为空');
  let httpBatchSupported;
  for (const transport of candidate.transports) {
    const url = getNodeRealUrl(candidate.chainId, key, transport);
    if (transport === 'http') {
      httpBatchSupported = (await probeHttpNode(url, candidate.chainId)).batchSupported;
    } else {
      await probeWssNode(url, candidate.chainId);
    }
  }
  return { ...candidate, key, httpBatchSupported };
}

export function addVerifiedNode(data, candidate) {
  const chain = data.chains[String(candidate.chainId)];
  if (!chain) throw new Error(`Chain ${candidate.chainId} 不在 RPC 配置中`);

  if (candidate.type === 'http') {
    const url = normalizeHttpUrl(candidate.url);
    if (chain.httpNodes.some((node) => normalizeHttpUrl(node.url).toLowerCase() === url.toLowerCase())) {
      throw new Error('该 HTTP RPC 已存在');
    }
    chain.httpNodes.push({
      id: buildConfiguredNodeId(candidate.chainId, 'http', url),
      url,
      verifiedChainId: candidate.chainId,
      batchSupported: candidate.batchSupported === true,
    });
  } else if (candidate.type === 'wss') {
    const url = normalizeWssUrl(candidate.url);
    chain.wssNodes ??= [];
    if (chain.wssNodes.some((node) => normalizeWssUrl(node.url).toLowerCase() === url.toLowerCase())) {
      throw new Error('该 WSS RPC 已存在');
    }
    chain.wssNodes.push({
      id: buildConfiguredNodeId(candidate.chainId, 'wss', url),
      url,
      verifiedChainId: candidate.chainId,
    });
  } else if (candidate.type === 'nodereal') {
    if (chain.nodeReal.some((node) => node.key.trim().toLowerCase() === candidate.key.trim().toLowerCase())) {
      throw new Error('该 NodeReal Key 已存在');
    }
    const node = {
      id: buildNodeRealNodeId(candidate.chainId, candidate.key),
      key: candidate.key.trim(),
      transports: candidate.transports,
      verifiedChainId: candidate.chainId,
    };
    if (candidate.transports.includes('http')) node.httpBatchSupported = candidate.httpBatchSupported === true;
    chain.nodeReal.push(node);
  } else {
    throw new Error(`不支持的 RPC 节点类型: ${candidate.type}`);
  }
  data.revision += 1;
  return validateRpcNodeData(data);
}

export function normalizeRpcNodeIds(data) {
  validateRpcNodeData(data);
  let changed = false;
  for (const [chainKey, chain] of Object.entries(data.chains)) {
    const chainId = Number(chainKey);
    for (const node of chain.httpNodes) {
      const id = buildConfiguredNodeId(chainId, 'http', node.url);
      if (node.id !== id) {
        node.id = id;
        changed = true;
      }
    }
    for (const node of configuredWssNodes(chain)) {
      const id = buildConfiguredNodeId(chainId, 'wss', node.url);
      if (node.id !== id) {
        node.id = id;
        changed = true;
      }
    }
    for (const node of chain.nodeReal) {
      const id = buildNodeRealNodeId(chainId, node.key);
      if (node.id !== id) {
        node.id = id;
        changed = true;
      }
    }
  }
  if (changed) data.revision += 1;
  validateRpcNodeData(data);
  return changed;
}

export function normalizeConfiguredHttpUrl(value) {
  return normalizeHttpUrl(value);
}

export function normalizeConfiguredWssUrl(value) {
  return normalizeWssUrl(value);
}
