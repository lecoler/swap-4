type RpcNodeTransport = 'http' | 'wss';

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

const RPC_NODE_CONFIG_BY_CHAIN_ID: Record<number, RpcNodeConfig> = {
    1: {
        nodeReal: [],
        httpUrls: ['https://ethereum.publicnode.com'],
        wssUrls: [],
    },
    56: {
        nodeReal: [
            // transport: 'http' 表示 HTTPS JSON-RPC endpoint，'wss' 表示 WebSocket endpoint。
            // 示例：
            // { key: 'node-real-http-key', transports: ['http'] },
            // { key: 'node-real-wss-key', transports: ['wss'] },
            { key: '672121fe482c44bcaa2274d5e635fe48', transports: ['http', 'wss'] },
        ],
        httpUrls: [
            'https://bsc-dataseed.binance.org',
            'https://rpc.muskswap.club/bsc',
        ],
        wssUrls: [],
    },
    8453: {
        nodeReal: [],
        httpUrls: ['https://mainnet.base.org'],
        wssUrls: [],
    },
    196: {
        nodeReal: [],
        httpUrls: ['https://rpc.xlayer.tech'],
        wssUrls: [],
    },
};

export function getRpcNodeConfig(chainId: number): RpcNodeConfig {
    return RPC_NODE_CONFIG_BY_CHAIN_ID[chainId] ?? EMPTY_RPC_NODE_CONFIG;
}

export function getRpcHttpUrls(chainId: number): string[] {
    const config = getRpcNodeConfig(chainId);
    return [...config.httpUrls];
}

export function getPrimaryRpcHttpUrl(chainId: number): string {
    const [url] = getRpcHttpUrls(chainId);
    if (!url) {
        throw new Error(`No HTTP RPC configured for chain ${chainId}`);
    }
    return url;
}
