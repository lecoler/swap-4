import { getChain } from '../../config/chains';
import { getRpcNodeConfig, type NodeRealNodeConfig } from '../../config/node';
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

function buildNodeRealEndpoints(chainId: number, nodes: readonly NodeRealNodeConfig[]): RpcEndpointConfig[] {
  return nodes.flatMap(({ key, transports }) => {
    const validTransports = transports.filter(
      (transport): transport is NodeRealTransport => transport === 'http' || transport === 'wss',
    );

    return validTransports.flatMap((transport) => {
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
    });
  });
}

export function getConfiguredRpcEndpoints(chainId: number): RpcEndpointConfig[] {
  getChain(chainId);
  const nodeConfig = getRpcNodeConfig(chainId);

  const endpoints: RpcEndpointConfig[] = [
    ...buildNodeRealEndpoints(chainId, nodeConfig.nodeReal),
    ...nodeConfig.publicHttpUrls.map((url, index) => ({
      id: `public:${chainId}:http:${index}`,
      chainId,
      kind: 'http' as const,
      source: 'public' as const,
      label: 'Public HTTP',
      url,
    })),
    ...nodeConfig.publicWssUrls.map((url, index) => ({
      id: `public:${chainId}:wss:${index}`,
      chainId,
      kind: 'wss' as const,
      source: 'public' as const,
      label: 'Public WSS',
      url,
    })),
    ...nodeConfig.httpUrls.map((url, index) => ({
      id: `configured:${chainId}:http:${index}`,
      chainId,
      kind: 'http' as const,
      source: 'configured' as const,
      label: 'Configured HTTP',
      url,
    })),
    ...nodeConfig.wssUrls.map((url, index) => ({
      id: `configured:${chainId}:wss:${index}`,
      chainId,
      kind: 'wss' as const,
      source: 'configured' as const,
      label: 'Configured WSS',
      url,
    })),
  ];

  // 链级节点统一维护在 config/node.ts，便于后续按 chainId 扩展。
  return uniqueEndpoints(endpoints);
}
