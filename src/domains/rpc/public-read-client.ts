import { createPublicClient, custom, fallback, http, webSocket } from 'viem';
import { getChain, toViemChain } from '../../config/chains';
import { getPrimaryRpcHttpUrl } from '../../config/node';
import { getSelectedRpcEndpoints, type RuntimeRpcEndpoint } from './rpc-selector';

function endpointTransport(endpoint: RuntimeRpcEndpoint) {
  if (endpoint.kind === 'wss' && endpoint.url) return webSocket(endpoint.url);
  if (endpoint.kind === 'injected' && endpoint.provider) return custom(endpoint.provider as never, { retryCount: 0 });
  return http(endpoint.url);
}

export function createPublicReadClient(chainId: number) {
  const chain = getChain(chainId);
  const endpoints = getSelectedRpcEndpoints(chainId).filter((endpoint) => !endpoint.disabled);
  const transports = endpoints.map(endpointTransport);
  const transport = transports.length > 1 ? fallback(transports, { rank: false }) : transports[0] ?? http(getPrimaryRpcHttpUrl(chainId));

  return createPublicClient({
    batch: { multicall: true },
    chain: toViemChain(chain),
    // RPC 顺序来自启动测速；这里显式关闭 viem 持续 ranking，只保留失败切换。
    transport,
  });
}
