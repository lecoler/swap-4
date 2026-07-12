import { createPublicClient, fallback, http, webSocket } from 'viem';
import { getChain, toViemChain } from '../../config/chains';
import { getPrimaryRpcHttpUrl } from '../../config/node';
import { getSelectedRpcBatchEndpoint, getSelectedRpcEndpoints, type RuntimeRpcEndpoint } from './rpc-selector';

function endpointTransport(endpoint: RuntimeRpcEndpoint) {
  if (endpoint.kind === 'wss' && endpoint.url) return webSocket(endpoint.url);
  return http(endpoint.url);
}

const clientCache = new Map<string, ReturnType<typeof createPublicClient>>();

function endpointSignature(endpoints: RuntimeRpcEndpoint[]): string {
  return endpoints
    .map((endpoint) => `${endpoint.id}:${endpoint.kind}:${endpoint.url ?? ''}:${endpoint.disabled ? 'disabled' : 'enabled'}:${endpoint.batchSupported ?? 'unknown'}`)
    .join('|');
}

const batchClientCache = new Map<string, ReturnType<typeof createPublicClient>>();

export function createPublicReadBatchClient(chainId: number) {
  const endpoint = getSelectedRpcBatchEndpoint(chainId);
  if (!endpoint?.url) return undefined;
  const cacheKey = `${chainId}:${endpoint.id}:${endpoint.url}`;
  const cached = batchClientCache.get(cacheKey);
  if (cached) return cached;

  const chain = getChain(chainId);
  const client = createPublicClient({
    chain: toViemChain(chain),
    transport: http(endpoint.url, {
      batch: {
        batchSize: 2,
        wait: 0,
      },
    }),
  });
  batchClientCache.set(cacheKey, client);
  return client;
}

export function createPublicReadClient(chainId: number) {
  const chain = getChain(chainId);
  const endpoints = getSelectedRpcEndpoints(chainId).filter((endpoint) => !endpoint.disabled);
  const signature = endpointSignature(endpoints);
  const cacheKey = `${chainId}:${signature}`;
  const cached = clientCache.get(cacheKey);
  if (cached) return cached;

  const transports = endpoints.map(endpointTransport);
  const transport = transports.length > 1 ? fallback(transports, { rank: false }) : transports[0] ?? http(getPrimaryRpcHttpUrl(chainId));

  const client = createPublicClient({
    batch: { multicall: true },
    chain: toViemChain(chain),
    // RPC 顺序来自启动测速；这里显式关闭 viem 持续 ranking，只保留失败切换。
    transport,
  });
  clientCache.set(cacheKey, client);
  return client;
}

export function clearPublicReadClientCacheForTests(): void {
  clientCache.clear();
  batchClientCache.clear();
}
