import rpcNodeData from './rpc-nodes.json' with { type: 'json' };
import injectedInternalRpcNodeData from './internal-rpc-node-data';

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

export interface ConfiguredWssNodeConfig {
  id: string;
  url: string;
  verifiedChainId: number;
}

export interface RpcNodeConfig {
  probeIntervalMs: number;
  nodeReal: readonly NodeRealNodeConfig[];
  httpNodes: readonly ConfiguredHttpNodeConfig[];
  wssNodes?: readonly ConfiguredWssNodeConfig[];
}

interface RpcNodeData {
  schemaVersion: number;
  revision: number;
  chains: Record<string, RpcNodeConfig>;
}

const publicData = rpcNodeData as RpcNodeData;
const internalData = injectedInternalRpcNodeData as RpcNodeData;
const EMPTY_RPC_NODE_CONFIG: RpcNodeConfig = {
  probeIntervalMs: 1_500,
  nodeReal: [],
  httpNodes: [],
  wssNodes: [],
};

function mergeChainConfig(chainId: string): RpcNodeConfig | undefined {
  const publicConfig = publicData.chains[chainId];
  const internalConfig = internalData.chains[chainId];
  if (!publicConfig) return undefined;
  if (!internalConfig) return publicConfig;
  return {
    probeIntervalMs: publicConfig.probeIntervalMs,
    nodeReal: [...publicConfig.nodeReal, ...internalConfig.nodeReal],
    httpNodes: [...publicConfig.httpNodes, ...internalConfig.httpNodes],
    wssNodes: [...(publicConfig.wssNodes ?? []), ...(internalConfig.wssNodes ?? [])],
  };
}

export const RPC_NODE_CONFIG_SCHEMA_VERSION = publicData.schemaVersion;
export const RPC_NODE_CONFIG_REVISION = `${publicData.revision}:${internalData.revision}`;

export function getRpcNodeConfig(chainId: number): RpcNodeConfig {
  return mergeChainConfig(String(chainId)) ?? EMPTY_RPC_NODE_CONFIG;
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
