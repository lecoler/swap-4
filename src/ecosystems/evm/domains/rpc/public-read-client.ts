import {
  createClient,
  fallback,
  http,
  webSocket,
  type Client,
  type PublicClient,
  type Transport,
} from 'viem';
import {
  call,
  estimateGas,
  getBalance,
  multicall,
  readContract,
  waitForTransactionReceipt,
} from 'viem/actions';
import { getChain, toViemChain } from '../../config/chains';
import { getPrimaryRpcHttpUrl } from '../../config/node';
import {
  getSelectedRpcBatchEndpoint,
  getSelectedRpcEndpoints,
  reportRpcEndpointError,
  reportRpcEndpointResponse,
  reportRpcEndpointSuccess,
  type RuntimeRpcEndpoint,
} from './rpc-selector';

function monitoredFetch(endpoint: RuntimeRpcEndpoint): typeof fetch {
  return async (input, init) => {
    try {
      const response = await fetch(input, init);
      reportRpcEndpointResponse(endpoint, response);
      return response;
    } catch (error) {
      reportRpcEndpointError(endpoint, error);
      throw error;
    }
  };
}

function monitorTransport(base: Transport, endpoint: RuntimeRpcEndpoint): Transport {
  return (config) => {
    const transport = base(config);
    const baseRequest = transport.request;
    const request = (async (args, options) => {
      try {
        const result = await baseRequest(args, options);
        reportRpcEndpointSuccess(endpoint);
        return result;
      } catch (error) {
        reportRpcEndpointError(endpoint, error);
        throw error;
      }
    }) as typeof baseRequest;
    return { ...transport, request };
  };
}

function endpointTransport(endpoint: RuntimeRpcEndpoint): Transport {
  if (endpoint.kind === 'wss' && endpoint.url) {
    return monitorTransport(webSocket(endpoint.url, { retryCount: 0 }), endpoint);
  }
  return monitorTransport(http(endpoint.url, { fetchFn: monitoredFetch(endpoint), retryCount: 0 }), endpoint);
}

type PublicReadActions = Pick<
  PublicClient,
  'call' | 'estimateGas' | 'getBalance' | 'multicall' | 'readContract' | 'waitForTransactionReceipt'
>;
type PublicReadClient = Client & PublicReadActions;

function withPublicReadActions(client: Client): PublicReadClient {
  const actions: PublicReadActions = {
    call: (parameters) => call(client, parameters),
    estimateGas: (parameters) => estimateGas(client, parameters),
    getBalance: (parameters) => getBalance(client, parameters),
    multicall: (parameters) => multicall(client, parameters),
    readContract: (parameters) => readContract(client, parameters),
    waitForTransactionReceipt: (parameters) => waitForTransactionReceipt(client, parameters),
  };
  return Object.assign(client, actions);
}

const clientCache = new Map<string, PublicReadClient>();
const endpointClientCache = new Map<string, PublicReadClient>();

function endpointSignature(endpoints: RuntimeRpcEndpoint[]): string {
  return endpoints
    .map((endpoint) => `${endpoint.id}:${endpoint.kind}:${endpoint.url ?? ''}:${endpoint.disabled ? 'disabled' : 'enabled'}:${endpoint.batchSupported ?? 'unknown'}`)
    .join('|');
}

const batchClientCache = new Map<string, PublicReadClient>();

export function createPublicReadEndpointClient(endpoint: RuntimeRpcEndpoint) {
  if (!endpoint.url) throw new Error(`RPC endpoint ${endpoint.id} has no URL`);
  const cacheKey = `${endpoint.chainId}:${endpoint.id}:${endpoint.kind}:${endpoint.url}`;
  const cached = endpointClientCache.get(cacheKey);
  if (cached) return cached;

  const chain = getChain(endpoint.chainId);
  const client = withPublicReadActions(createClient({
    batch: { multicall: true },
    chain: toViemChain(chain),
    transport: endpointTransport(endpoint),
  }));
  endpointClientCache.set(cacheKey, client);
  return client;
}

export function createPublicReadBatchClient(chainId: number) {
  const endpoint = getSelectedRpcBatchEndpoint(chainId);
  if (!endpoint?.url) return undefined;
  const cacheKey = `${chainId}:${endpoint.id}:${endpoint.url}`;
  const cached = batchClientCache.get(cacheKey);
  if (cached) return cached;

  const chain = getChain(chainId);
  const client = withPublicReadActions(createClient({
    chain: toViemChain(chain),
    transport: monitorTransport(http(endpoint.url, {
      batch: {
        batchSize: 2,
        wait: 0,
      },
      fetchFn: monitoredFetch(endpoint),
      retryCount: 0,
    }), endpoint),
  }));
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
  const transport = transports.length > 1
    ? fallback(transports, { rank: false, retryCount: 0 })
    : transports[0] ?? http(getPrimaryRpcHttpUrl(chainId));

  const client = withPublicReadActions(createClient({
    batch: { multicall: true },
    chain: toViemChain(chain),
    // RPC 顺序来自启动测速；这里显式关闭 viem 持续 ranking，只保留失败切换。
    transport,
  }));
  clientCache.set(cacheKey, client);
  return client;
}

export function clearPublicReadClientCacheForTests(): void {
  clientCache.clear();
  batchClientCache.clear();
  endpointClientCache.clear();
}
