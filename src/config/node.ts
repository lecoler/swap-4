export type RpcNodeTransport = 'http' | 'wss';

export interface NodeRealNodeConfig {
  key: string;
  transports: readonly RpcNodeTransport[];
}

export interface RpcNodeConfig {
  nodeReal: readonly NodeRealNodeConfig[];
  publicHttpUrls: readonly string[];
  publicWssUrls: readonly string[];
  httpUrls: readonly string[];
  wssUrls: readonly string[];
}

const EMPTY_RPC_NODE_CONFIG: RpcNodeConfig = {
  nodeReal: [],
  publicHttpUrls: [],
  publicWssUrls: [],
  httpUrls: [],
  wssUrls: [],
};

export const RPC_NODE_CONFIG_BY_CHAIN_ID: Record<number, RpcNodeConfig> = {
  1: {
    nodeReal: [],
    publicHttpUrls: ['https://ethereum.publicnode.com'],
    publicWssUrls: [],
    httpUrls: [],
    wssUrls: [],
  },
  56: {
    nodeReal: [
      // transport: 'http' 表示 HTTPS JSON-RPC endpoint，'wss' 表示 WebSocket endpoint。
      // 示例：
      // { key: 'node-real-http-key', transports: ['http'] },
      // { key: 'node-real-wss-key', transports: ['wss'] },
      // { key: 'node-real-both-key', transports: ['http', 'wss'] },
    ],
    publicHttpUrls: ['https://bsc-dataseed.binance.org'],
    publicWssUrls: [],
    httpUrls: [],
    wssUrls: [],
  },
  8453: {
    nodeReal: [],
    publicHttpUrls: ['https://mainnet.base.org'],
    publicWssUrls: [],
    httpUrls: [],
    wssUrls: [],
  },
  196: {
    nodeReal: [],
    publicHttpUrls: ['https://rpc.xlayer.tech'],
    publicWssUrls: [],
    httpUrls: [],
    wssUrls: [],
  },
};

export function getRpcNodeConfig(chainId: number): RpcNodeConfig {
  return RPC_NODE_CONFIG_BY_CHAIN_ID[chainId] ?? EMPTY_RPC_NODE_CONFIG;
}

export function getRpcHttpUrls(chainId: number): string[] {
  const config = getRpcNodeConfig(chainId);
  return [...config.publicHttpUrls, ...config.httpUrls];
}

export function getPrimaryRpcHttpUrl(chainId: number): string {
  const [url] = getRpcHttpUrls(chainId);
  if (!url) {
    throw new Error(`No HTTP RPC configured for chain ${chainId}`);
  }
  return url;
}
