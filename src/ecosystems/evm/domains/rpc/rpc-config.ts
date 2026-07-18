import { getChain } from '../../config/chains';
import { getRpcNodeConfig, type NodeRealNodeConfig } from '../../config/node';
import { getNodeRealRpcUrl, type NodeRealTransport } from './nodereal';

export type RpcEndpointKind = 'http' | 'wss';
export type RpcEndpointSource = 'nodereal' | 'configured';

export interface RpcEndpointConfig {
  id: string;
  chainId: number;
  kind: RpcEndpointKind;
  source: RpcEndpointSource;
  label: string;
  url?: string;
  batchSupported?: boolean;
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
  return nodes.flatMap(({ id, key, transports, httpBatchSupported }) => {
    const validTransports = transports.filter(
      (transport): transport is NodeRealTransport => transport === 'http' || transport === 'wss',
    );

    return validTransports.flatMap((transport) => {
      const url = getNodeRealRpcUrl({ chainId, key, transport });
      if (!url) return [];
      return [{
        id: `${id}:${transport}`,
        chainId,
        kind: transport,
        source: 'nodereal' as const,
        label: `NodeReal ${transport.toUpperCase()}`,
        url,
        batchSupported: transport === 'http' ? httpBatchSupported === true : false,
      }];
    });
  });
}

export function getConfiguredRpcEndpoints(chainId: number): RpcEndpointConfig[] {
  getChain(chainId);
  const nodeConfig = getRpcNodeConfig(chainId);

  const endpoints: RpcEndpointConfig[] = [
    ...buildNodeRealEndpoints(chainId, nodeConfig.nodeReal),
    ...nodeConfig.httpNodes.map((node) => ({
      id: node.id,
      chainId,
      kind: 'http' as const,
      source: 'configured' as const,
      label: 'Configured HTTP',
      url: node.url,
      batchSupported: node.batchSupported,
    })),
    ...(nodeConfig.wssNodes ?? []).map((node) => ({
      id: node.id,
      chainId,
      kind: 'wss' as const,
      source: 'configured' as const,
      label: 'Configured WSS',
      url: node.url,
      batchSupported: false,
    })),
  ];

  // 链级节点统一维护在 config/node.ts，便于后续按 chainId 扩展。
  return uniqueEndpoints(endpoints);
}
