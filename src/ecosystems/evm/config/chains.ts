import type { Chain } from 'viem';
import { getSelectableEvmChainIds } from '../../../config/networks';
import { getRpcHttpUrls } from './node';

export interface AppChain {
  id: number;
  key: string;
  name: string;
  geckoNetwork: string | null;
  feeConfigVersion: string;
  expectedBlockTimeMs: number;
  nativeCurrency: {
    name: string;
    symbol: string;
    decimals: number;
  };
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
    expectedBlockTimeMs: 12_000,
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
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
    expectedBlockTimeMs: 450,
    nativeCurrency: { name: 'BNB', symbol: 'BNB', decimals: 18 },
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
    expectedBlockTimeMs: 2_000,
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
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
    expectedBlockTimeMs: 1_000,
    nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 },
    blockExplorerUrl: 'https://www.oklink.com/xlayer',
    multicall3Address: MULTICALL3_ADDRESS,
  },
];

export function isSelectableChainId(chainId: number): boolean {
  return getSelectableEvmChainIds().includes(chainId);
}

export function getSelectableChains(chains: AppChain[] = SUPPORTED_CHAINS): AppChain[] {
  const byId = new Map(chains.map((chain) => [chain.id, chain]));
  return getSelectableEvmChainIds().flatMap((chainId) => {
    const chain = byId.get(chainId);
    return chain ? [chain] : [];
  });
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
  const rpcUrls = getRpcHttpUrls(chain.id);
  return {
    id: chain.id,
    name: chain.name,
    nativeCurrency: chain.nativeCurrency,
    rpcUrls: {
      default: { http: rpcUrls },
      public: { http: rpcUrls },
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
