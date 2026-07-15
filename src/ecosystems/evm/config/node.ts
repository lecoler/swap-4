import rpcNodeData from './rpc-nodes.json' with { type: 'json' };

export type RpcNodeTransport = 'http' | 'wss';

export interface NodeRealNodeConfig {
  id: string;
  key: string;
  transports: readonly RpcNodeTransport[];
  verifiedChainId: number;
  httpBatchSupported?: boolean;
}

export interface ConfiguredHttpNodeConfig {
  id: string;
  url: string;
  verifiedChainId: number;
  batchSupported: boolean;
}

export interface RpcNodeConfig {
  probeIntervalMs: number;
  nodeReal: readonly NodeRealNodeConfig[];
  httpNodes: readonly ConfiguredHttpNodeConfig[];
}

interface RpcNodeData {
  schemaVersion: number;
  revision: number;
  chains: Record<string, RpcNodeConfig>;
}

const data = rpcNodeData as RpcNodeData;
const EMPTY_RPC_NODE_CONFIG: RpcNodeConfig = {
  probeIntervalMs: 1_500,
  nodeReal: [],
  httpNodes: [],
};

export const RPC_NODE_CONFIG_SCHEMA_VERSION = data.schemaVersion;
export const RPC_NODE_CONFIG_REVISION = data.revision;

export function getRpcNodeConfig(chainId: number): RpcNodeConfig {
  return data.chains[String(chainId)] ?? EMPTY_RPC_NODE_CONFIG;
}

export function getRpcProbeIntervalMs(chainId: number): number {
  return getRpcNodeConfig(chainId).probeIntervalMs;
}

export function getRpcHttpUrls(chainId: number): string[] {
  return getRpcNodeConfig(chainId).httpNodes.map((node) => node.url);
}

export function getPrimaryRpcHttpUrl(chainId: number): string {
  const [url] = getRpcHttpUrls(chainId);
  if (!url) {
    throw new Error(`No HTTP RPC configured for chain ${chainId}`);
  }
  return url;
}
