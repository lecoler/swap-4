export type RpcNodeTransport = 'http' | 'wss';

export interface RpcNodeConfig {
  nodeRealKeys: readonly string[];
  nodeRealTransports: readonly RpcNodeTransport[];
  httpUrls: readonly string[];
  wssUrls: readonly string[];
}

const EMPTY_RPC_NODE_CONFIG: RpcNodeConfig = {
  nodeRealKeys: [],
  nodeRealTransports: ['http', 'wss'],
  httpUrls: [],
  wssUrls: [],
};

export const RPC_NODE_CONFIG_BY_CHAIN_ID: Record<number, RpcNodeConfig> = {
  56: {
    nodeRealKeys: [],
    nodeRealTransports: ['http', 'wss'],
    httpUrls: [],
    wssUrls: [],
  },
};

export function getRpcNodeConfig(chainId: number): RpcNodeConfig {
  return RPC_NODE_CONFIG_BY_CHAIN_ID[chainId] ?? EMPTY_RPC_NODE_CONFIG;
}
