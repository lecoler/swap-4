export type RpcNodeTransport = 'http' | 'wss';

export interface NodeRealNodeConfig {
  key: string;
  transports: readonly RpcNodeTransport[];
}

export interface RpcNodeConfig {
  nodeReal: readonly NodeRealNodeConfig[];
  httpUrls: readonly string[];
  wssUrls: readonly string[];
}

const EMPTY_RPC_NODE_CONFIG: RpcNodeConfig = {
  nodeReal: [],
  httpUrls: [],
  wssUrls: [],
};

export const RPC_NODE_CONFIG_BY_CHAIN_ID: Record<number, RpcNodeConfig> = {
  56: {
    nodeReal: [
      // transport: 'http' 表示 HTTPS JSON-RPC endpoint，'wss' 表示 WebSocket endpoint。
      // 示例：
      // { key: 'node-real-http-key', transports: ['http'] },
      // { key: 'node-real-wss-key', transports: ['wss'] },
      // { key: 'node-real-both-key', transports: ['http', 'wss'] },
    ],
    httpUrls: [],
    wssUrls: [],
  },
};

export function getRpcNodeConfig(chainId: number): RpcNodeConfig {
  return RPC_NODE_CONFIG_BY_CHAIN_ID[chainId] ?? EMPTY_RPC_NODE_CONFIG;
}
