import type { Chain } from 'viem';

export interface AppChain {
  id: number;
  key: string;
  name: string;
  geckoNetwork: string | null;
  feeConfigVersion: string;
  nativeCurrency: {
    name: string;
    symbol: string;
    decimals: number;
  };
  rpcUrls: string[];
  blockExplorerUrl?: string;
  multicall3Address?: `0x${string}`;
  wrappedNative?: {
    symbol: string;
    address: `0x${string}`;
    decimals: number;
    standard: 'weth9';
  };
}

export const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
export const MULTICALL3_ADDRESS = '0xcA11bde05977b3631167028862bE2a173976CA11';

export const SUPPORTED_CHAINS: AppChain[] = [
  {
    id: 1,
    key: 'ethereum',
    name: 'ETH',
    geckoNetwork: 'eth',
    feeConfigVersion: '1',
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: ['https://ethereum.publicnode.com'],
    blockExplorerUrl: 'https://etherscan.io',
    multicall3Address: MULTICALL3_ADDRESS,
    wrappedNative: {
      symbol: 'WETH',
      address: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
      decimals: 18,
      standard: 'weth9',
    },
  },
  {
    id: 56,
    key: 'bsc',
    name: 'BSC',
    geckoNetwork: 'bsc',
    feeConfigVersion: '7',
    nativeCurrency: { name: 'BNB', symbol: 'BNB', decimals: 18 },
    rpcUrls: ['https://bsc-dataseed.binance.org'],
    blockExplorerUrl: 'https://bscscan.com',
    multicall3Address: MULTICALL3_ADDRESS,
    wrappedNative: {
      symbol: 'WBNB',
      address: '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c',
      decimals: 18,
      standard: 'weth9',
    },
  },
  {
    id: 8453,
    key: 'base',
    name: 'BASE',
    geckoNetwork: 'base',
    feeConfigVersion: '1',
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: ['https://mainnet.base.org'],
    blockExplorerUrl: 'https://basescan.org',
    multicall3Address: MULTICALL3_ADDRESS,
    wrappedNative: {
      symbol: 'WETH',
      address: '0x4200000000000000000000000000000000000006',
      decimals: 18,
      standard: 'weth9',
    },
  },
  {
    id: 196,
    key: 'xlayer',
    name: 'XLayer',
    geckoNetwork: null,
    feeConfigVersion: '1',
    nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 },
    rpcUrls: ['https://rpc.xlayer.tech'],
    blockExplorerUrl: 'https://www.oklink.com/xlayer',
    multicall3Address: MULTICALL3_ADDRESS,
  },
];

export const SELECTABLE_CHAIN_IDS = [56] as const;

export function isSelectableChainId(chainId: number): boolean {
  // RouteFi Onchain 当前生产只开放 BSC，其他链配置先保留但不展示可切换入口。
  return SELECTABLE_CHAIN_IDS.some((id) => id === chainId);
}

export function getSelectableChains(chains: AppChain[] = SUPPORTED_CHAINS): AppChain[] {
  return chains.filter((chain) => isSelectableChainId(chain.id));
}

export function getChain(chainId: number): AppChain {
  const chain = SUPPORTED_CHAINS.find((item) => item.id === chainId);
  if (!chain) {
    throw new Error(`Unsupported chain ${chainId}`);
  }
  return chain;
}

export function getBlockExplorerTxUrl(chainId: number, txHash: string): string | undefined {
  const chain = SUPPORTED_CHAINS.find((item) => item.id === chainId);
  if (!chain?.blockExplorerUrl) return undefined;
  return `${chain.blockExplorerUrl.replace(/\/$/, '')}/tx/${txHash}`;
}

export function toViemChain(chain: AppChain): Chain {
  return {
    id: chain.id,
    name: chain.name,
    nativeCurrency: chain.nativeCurrency,
    rpcUrls: {
      default: { http: chain.rpcUrls },
      public: { http: chain.rpcUrls },
    },
    blockExplorers: chain.blockExplorerUrl
      ? {
          default: {
            name: `${chain.name} Explorer`,
            url: chain.blockExplorerUrl,
          },
        }
      : undefined,
    contracts: chain.multicall3Address
      ? {
          multicall3: {
            address: chain.multicall3Address,
          },
        }
      : undefined,
  };
}

export function chainIdToHex(chainId: number): `0x${string}` {
  return `0x${chainId.toString(16)}`;
}
