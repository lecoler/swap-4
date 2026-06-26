import { getChain } from '../../config/chains';
import { getNodeRealRpcUrl, type NodeRealTransport } from './nodereal';

export type RpcEndpointKind = 'http' | 'wss' | 'injected';
export type RpcEndpointSource = 'nodereal' | 'configured' | 'public' | 'injected';

export interface RpcEndpointConfig {
  id: string;
  chainId: number;
  kind: RpcEndpointKind;
  source: RpcEndpointSource;
  label: string;
  url?: string;
}

function splitEnvList(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function uniqueEndpoints(endpoints: RpcEndpointConfig[]): RpcEndpointConfig[] {
  const seen = new Set<string>();
  const output: RpcEndpointConfig[] = [];
  for (const endpoint of endpoints) {
    const key = `${endpoint.kind}:${endpoint.url ?? endpoint.id}`.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    output.push(endpoint);
  }
  return output;
}

function buildNodeRealEndpoints(chainId: number, keys: string[], transports: NodeRealTransport[]): RpcEndpointConfig[] {
  return keys.flatMap((key) =>
    transports.flatMap((transport) => {
      const url = getNodeRealRpcUrl({ chainId, key, transport });
      if (!url) return [];
      return [{
        id: `nodereal:${chainId}:${transport}:${key.slice(0, 6)}`,
        chainId,
        kind: transport,
        source: 'nodereal' as const,
        label: `NodeReal ${transport.toUpperCase()}`,
        url,
      }];
    }),
  );
}

export function getConfiguredRpcEndpoints(chainId: number): RpcEndpointConfig[] {
  const chain = getChain(chainId);
  const nodeRealKeys = splitEnvList(import.meta.env.VITE_BSC_NODEREAL_KEYS);
  const httpUrls = splitEnvList(import.meta.env.VITE_BSC_RPC_HTTP_URLS);
  const wssUrls = splitEnvList(import.meta.env.VITE_BSC_RPC_WSS_URLS);
  const includeWss = import.meta.env.VITE_BSC_RPC_INCLUDE_WSS !== 'false';

  const endpoints: RpcEndpointConfig[] = [
    ...buildNodeRealEndpoints(chainId, nodeRealKeys, includeWss ? ['http', 'wss'] : ['http']),
    ...httpUrls.map((url, index) => ({
      id: `configured:${chainId}:http:${index}`,
      chainId,
      kind: 'http' as const,
      source: 'configured' as const,
      label: 'Configured HTTP',
      url,
    })),
    ...wssUrls.map((url, index) => ({
      id: `configured:${chainId}:wss:${index}`,
      chainId,
      kind: 'wss' as const,
      source: 'configured' as const,
      label: 'Configured WSS',
      url,
    })),
    ...chain.rpcUrls.map((url, index) => ({
      id: `public:${chainId}:http:${index}`,
      chainId,
      kind: 'http' as const,
      source: 'public' as const,
      label: 'Public HTTP',
      url,
    })),
  ];

  // RPC key 从 env 注入，源码只保留拼接规则；开发和生产可用不同 env 列表。
  return uniqueEndpoints(endpoints);
}
