import {
  createClient,
  fallback,
  http,
  HttpRequestError,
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
  createRpcUnavailableError,
  getAvailableRpcEndpoints,
  getSelectedRpcBatchEndpoint,
  getSelectedRpcEndpoints,
  isRpcEndpointAvailable,
  reportRpcEndpointError,
  reportRpcEndpointSuccess,
  type RuntimeRpcEndpoint,
} from './rpc-selector';

function monitorTransport(base: Transport, endpoint: RuntimeRpcEndpoint): Transport {
  // HTTP 与 WSS 都只在 transport 结算时计数；同一批请求共享的失败只记一次。
  const reportedErrors = new WeakSet<object>();
  return (config) => {
    const transport = base(config);
    const baseRequest = transport.request;
    const request = (async (args, options) => {
      // endpoint/batch client 可能被长期缓存，必须在实际请求前再次检查。
      if (!isRpcEndpointAvailable(endpoint)) throw createRpcUnavailableError(endpoint.chainId);
      try {
        const result = await baseRequest(args, options);
        reportRpcEndpointSuccess(endpoint);
        return result;
      } catch (error) {
        if (!options?.signal?.aborted && (!error || typeof error !== 'object' || !reportedErrors.has(error))) {
          if (error && typeof error === 'object') reportedErrors.add(error);
          reportRpcEndpointError(endpoint, error);
        }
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
  return monitoredHttpTransport(endpoint);
}

function monitoredHttpTransport(endpoint: RuntimeRpcEndpoint, batch = false): Transport {
  return monitorTransport(http(endpoint.url, {
    batch: batch ? { batchSize: 2, wait: 0 } : false,
    retryCount: 0,
    onFetchResponse(response) {
      // 部分供应商在 HTTP 429 中返回 JSON-RPC error，提前保留其 Retry-After，避免解析后丢失响应头。
      if (response.status === 429) throw new HttpRequestError({
        status: response.status, headers: response.headers, url: endpoint.url!,
        details: 'Too many requests.',
      });
    },
  }), endpoint);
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

const clientCache = new Map<number, PublicReadClient>();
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

export function createPublicEstimateGasClient(chainId: number): Pick<PublicReadClient, 'estimateGas'> {
  // 提交预检固定使用当前健康排序中的一个内置节点，不套用公共读取的失败切换。
  const endpoint = getAvailableRpcEndpoints(chainId)[0];
  if (!endpoint) throw createRpcUnavailableError(chainId);
  return createPublicReadEndpointClient(endpoint);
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
    transport: monitoredHttpTransport(endpoint, true),
  }));
  batchClientCache.set(cacheKey, client);
  return client;
}

export function createPublicReadClient(chainId: number) {
  const chain = getChain(chainId);
  const cached = clientCache.get(chainId);
  if (cached) return cached;

  const transport: Transport = (config) => {
    let currentSignature: string;
    let currentTransport: ReturnType<Transport>;
    const resolveTransport = (currentEndpoints = getSelectedRpcEndpoints(chainId).filter((endpoint) => !endpoint.disabled)) => {
      const nextSignature = endpointSignature(currentEndpoints);
      if (!currentTransport || currentSignature !== nextSignature) {
        const transports = currentEndpoints.map(endpointTransport);
        const base = transports.length > 1
          ? fallback(transports, { rank: false, retryCount: 0 })
          : transports[0] ?? http(getPrimaryRpcHttpUrl(chainId), { retryCount: 0 });
        currentTransport = base(config);
        currentSignature = nextSignature;
      }
      return currentTransport;
    };
    const initial = resolveTransport();
    return {
      ...initial,
      // 长期持有 client 的余额/授权等使用方也必须消费最新健康排序。
      request: async (args, options) => {
        const available = getAvailableRpcEndpoints(chainId);
        if (!available.length) throw createRpcUnavailableError(chainId);
        return resolveTransport(available).request(args, options);
      },
    };
  };

  const client = withPublicReadActions(createClient({
    batch: { multicall: true },
    chain: toViemChain(chain),
    // RPC 顺序来自启动测速；这里显式关闭 viem 持续 ranking，只保留失败切换。
    transport,
  }));
  clientCache.set(chainId, client);
  return client;
}

export function clearPublicReadClientCacheForTests(): void {
  clientCache.clear();
  batchClientCache.clear();
  endpointClientCache.clear();
}
