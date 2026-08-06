import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

export const RPC_NODE_CONFIG_PATH = resolve(process.cwd(), 'src/ecosystems/evm/config/rpc-nodes.json');
export const INTERNAL_RPC_NODE_CONFIG_PATH = resolve(
  process.cwd(),
  'src/ecosystems/evm/config/rpc-nodes.internal.local.json',
);

const REQUEST_TIMEOUT_MS = 5_000;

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

export function normalizeVerificationOrigin(value) {
  const normalized = value.trim();
  if (!normalized) return undefined;
  const parsed = new URL(normalized);
  const isLocalHttp = parsed.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname);
  if (parsed.protocol !== 'https:' && !isLocalHttp) {
    throw new Error('验证 Origin 必须使用 https://；仅 localhost 可使用 http://');
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash || (parsed.pathname && parsed.pathname !== '/')) {
    throw new Error('验证 Origin 只能包含 scheme、hostname 和可选端口');
  }
  return parsed.origin;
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

function nodeIdMarker(url) {
  const pathSegments = url.pathname.split('/').filter(Boolean);
  if (pathSegments.length === 0) return nodeIdSlug(url.hostname.split('.')[0] ?? '') || 'rpc';
  const marker = nodeIdSlug(pathSegments.at(-1) ?? '');
  return marker.slice(-4) || 'rpc';
}

function allocateConfiguredNodeId(baseId, usedIds) {
  if (!usedIds.has(baseId)) return baseId;
  let suffix = 2;
  while (usedIds.has(`${baseId}-${suffix}`)) suffix += 1;
  return `${baseId}-${suffix}`;
}

export function buildConfiguredNodeId(chainId, transport, value) {
  const url = transport === 'http' ? normalizeHttpUrl(value) : normalizeWssUrl(value);
  const parsed = new URL(url);
  const protocol = transport === 'http' ? 'h' : 's';
  return `${protocol}${chainId}-${nodeIdMarker(parsed)}`;
}

function assertUniqueIds(data) {
  const ids = new Set();
  for (const chain of Object.values(data.chains)) {
    for (const node of [...chain.httpNodes, ...configuredWssNodes(chain)]) {
      if (ids.has(node.id)) throw new Error(`重复 RPC 节点 ID: ${node.id}`);
      ids.add(node.id);
    }
  }
}

function assertDisabled(node, chainId) {
  if (typeof node.disabled !== 'boolean') {
    throw new Error(`Chain ${chainId} Node ${node.id ?? '(unknown)'} 缺少 disabled`);
  }
}

export function validateRpcNodeData(data) {
  if (!isObject(data)) throw new Error('RPC 配置根节点必须是对象');
  if (data.schemaVersion !== 2) throw new Error(`不支持的 RPC 配置 schemaVersion: ${data.schemaVersion}`);
  if (!isPositiveInteger(data.revision)) throw new Error('RPC 配置 revision 必须是正整数');
  if (!isObject(data.chains)) throw new Error('RPC 配置 chains 必须是对象');

  for (const [chainKey, chain] of Object.entries(data.chains)) {
    const chainId = Number(chainKey);
    if (!isPositiveInteger(chainId)) throw new Error(`非法 Chain ID: ${chainKey}`);
    if (!isObject(chain)) throw new Error(`Chain ${chainId} 配置必须是对象`);
    if (!isPositiveInteger(chain.probeIntervalMs)) throw new Error(`Chain ${chainId} 缺少合法 probeIntervalMs`);
    if (
      !Array.isArray(chain.httpNodes)
      || (chain.wssNodes !== undefined && !Array.isArray(chain.wssNodes))
    ) {
      throw new Error(`Chain ${chainId} 节点列表必须是数组`);
    }

    const httpUrls = new Set();
    for (const node of chain.httpNodes) {
      if (!isObject(node) || typeof node.id !== 'string' || !node.id.trim()) throw new Error(`Chain ${chainId} HTTP 节点缺少 ID`);
      assertDisabled(node, chainId);
      if (node.verifiedChainId !== chainId) throw new Error(`Node ${node.id} verifiedChainId 不匹配`);
      if (typeof node.batchSupported !== 'boolean') throw new Error(`Node ${node.id} 缺少 batchSupported`);
      const normalizedUrl = normalizeHttpUrl(String(node.url ?? ''));
      if (httpUrls.has(normalizedUrl.toLowerCase())) throw new Error(`Chain ${chainId} 存在重复 HTTP URL`);
      httpUrls.add(normalizedUrl.toLowerCase());
    }

    const wssUrls = new Set();
    for (const node of configuredWssNodes(chain)) {
      if (!isObject(node) || typeof node.id !== 'string' || !node.id.trim()) throw new Error(`Chain ${chainId} WSS 节点缺少 ID`);
      assertDisabled(node, chainId);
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
  return { schemaVersion: 2, revision: 1, chains: {} };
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
    httpNodes: [...chain.httpNodes],
    wssNodes: [...configuredWssNodes(chain)],
  }]));
  for (const [chainId, internalChain] of Object.entries(internalData.chains)) {
    const publicChain = chains[chainId];
    if (!publicChain) throw new Error(`内部 RPC Chain ${chainId} 未在公共配置中定义`);
    if (publicChain.probeIntervalMs !== internalChain.probeIntervalMs) {
      throw new Error(`Chain ${chainId} 内部与公共 probeIntervalMs 不一致`);
    }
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

export function parseProbeIntervalMs(value) {
  const probeIntervalMs = Number(String(value).trim());
  if (!isPositiveInteger(probeIntervalMs)) throw new Error('probeIntervalMs 必须是正整数');
  return probeIntervalMs;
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

export function parseDefaultYesConfirmation(value) {
  const normalized = value.trim().toLowerCase();
  if (!normalized || normalized === 'y' || normalized === 'yes') return true;
  if (normalized === 'n' || normalized === 'no') return false;
  throw new Error('确认选项请输入 y 或 n');
}

async function fetchJsonRpc(url, body, verificationOrigin) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(verificationOrigin ? { origin: verificationOrigin } : {}),
      },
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

export async function probeHttpNode(url, expectedChainId, options = {}) {
  const verificationOrigin = normalizeVerificationOrigin(options.verificationOrigin ?? '');
  const chainResponse = await fetchJsonRpc(
    url,
    { jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] },
    verificationOrigin,
  );
  const chainId = Number(parseHexInteger(chainResponse?.result, 'eth_chainId'));
  if (chainId !== expectedChainId) throw new Error(`Chain ID 不匹配，期望 ${expectedChainId}，实际 ${chainId}`);

  let batchSupported;
  try {
    const batchResponse = await fetchJsonRpc(
      url,
      [
        { jsonrpc: '2.0', id: 11, method: 'eth_blockNumber', params: [] },
        { jsonrpc: '2.0', id: 12, method: 'eth_blockNumber', params: [] },
      ],
      verificationOrigin,
    );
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
    const { batchSupported } = await probeHttpNode(url, candidate.chainId, {
      verificationOrigin: candidate.verificationOrigin,
    });
    const persistableCandidate = { ...candidate };
    delete persistableCandidate.verificationOrigin;
    return { ...persistableCandidate, url, batchSupported };
  }

  if (candidate.type === 'wss') {
    const url = normalizeWssUrl(candidate.url);
    await probeWssNode(url, candidate.chainId);
    return { ...candidate, url };
  }

  throw new Error(`不支持的 RPC 节点类型: ${candidate.type}`);
}

export function addVerifiedNode(data, candidate, options = {}) {
  validateRpcNodeData(data);
  if (candidate.type !== 'http' && candidate.type !== 'wss') {
    throw new Error(`不支持的 RPC 节点类型: ${candidate.type}`);
  }

  const chainKey = String(candidate.chainId);
  const existingChain = data.chains[chainKey];
  const shouldCreateChain = options.probeIntervalMs !== undefined;
  if (existingChain && shouldCreateChain) {
    throw new Error(`Chain ${candidate.chainId} 已存在，不能通过添加节点修改 probeIntervalMs`);
  }
  if (!existingChain && !shouldCreateChain) {
    throw new Error(`Chain ${candidate.chainId} 不在 RPC 配置中，首次添加公共节点时必须提供 probeIntervalMs`);
  }
  const chain = existingChain ?? {
    probeIntervalMs: parseProbeIntervalMs(options.probeIntervalMs),
    httpNodes: [],
    wssNodes: [],
  };

  if (candidate.type === 'http') {
    const url = normalizeHttpUrl(candidate.url);
    if (chain.httpNodes.some((node) => normalizeHttpUrl(node.url).toLowerCase() === url.toLowerCase())) {
      throw new Error('该 HTTP RPC 已存在');
    }
    const usedIds = new Set([...chain.httpNodes, ...configuredWssNodes(chain)].map((node) => node.id));
    chain.httpNodes.push({
      id: allocateConfiguredNodeId(buildConfiguredNodeId(candidate.chainId, 'http', url), usedIds),
      url,
      verifiedChainId: candidate.chainId,
      batchSupported: candidate.batchSupported === true,
      disabled: candidate.disabled === true,
    });
  } else if (candidate.type === 'wss') {
    const url = normalizeWssUrl(candidate.url);
    chain.wssNodes ??= [];
    if (chain.wssNodes.some((node) => normalizeWssUrl(node.url).toLowerCase() === url.toLowerCase())) {
      throw new Error('该 WSS RPC 已存在');
    }
    const usedIds = new Set([...chain.httpNodes, ...configuredWssNodes(chain)].map((node) => node.id));
    chain.wssNodes.push({
      id: allocateConfiguredNodeId(buildConfiguredNodeId(candidate.chainId, 'wss', url), usedIds),
      url,
      verifiedChainId: candidate.chainId,
      disabled: candidate.disabled === true,
    });
  }
  if (!existingChain) data.chains[chainKey] = chain;
  data.revision += 1;
  return validateRpcNodeData(data);
}

export function normalizeRpcNodeIds(data) {
  validateRpcNodeData(data);
  let changed = false;
  const usedIds = new Set();
  for (const [chainKey, chain] of Object.entries(data.chains)) {
    const chainId = Number(chainKey);
    for (const node of chain.httpNodes) {
      const id = allocateConfiguredNodeId(buildConfiguredNodeId(chainId, 'http', node.url), usedIds);
      usedIds.add(id);
      if (node.id !== id) {
        node.id = id;
        changed = true;
      }
    }
    for (const node of configuredWssNodes(chain)) {
      const id = allocateConfiguredNodeId(buildConfiguredNodeId(chainId, 'wss', node.url), usedIds);
      usedIds.add(id);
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
