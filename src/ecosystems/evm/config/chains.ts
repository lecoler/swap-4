import type { Chain } from 'viem';
import { getSelectableEvmChainIds } from '../../../config/networks';
import { getRpcHttpUrls } from './node';
import {
  ARBITRUM_WETH_ADDRESS,
  BASE_WETH_ADDRESS,
  BSC_WBNB_ADDRESS,
  ETHEREUM_WETH_ADDRESS,
  MULTICALL3_ADDRESS,
  PGP_MULTICALL3_ADDRESS,
  PGP_WPGA_ADDRESS,
  ROBINHOOD_WETH_ADDRESS,
  X_LAYER_WOKB_ADDRESS,
} from './chain-addresses';

export {
  ARBITRUM_WETH_ADDRESS,
  BASE_WETH_ADDRESS,
  BSC_WBNB_ADDRESS,
  ETHEREUM_WETH_ADDRESS,
  MULTICALL3_ADDRESS,
  PGP_MULTICALL3_ADDRESS,
  ROBINHOOD_WETH_ADDRESS,
  X_LAYER_WOKB_ADDRESS,
  ZERO_ADDRESS,
} from './chain-addresses';

export interface AppChain {
  id: number;
  key: string;
  name: string;
  geckoNetwork: string | null;
  feeConfigVersion: string;
  expectedBlockTimeMs: number;
  supportsEip1559?: boolean;
  transactionType?: 'legacy' | 'eip1559';
  nativeCurrency: {
    name: string;
    symbol: string;
    decimals: number;
  };
  blockExplorerUrl?: string;
  blockExplorerIconSrc?: string;
  multicall3Address?: `0x${string}`;
  wrappedNative?: {
    symbol: string;
    address: `0x${string}`;
    decimals: number;
    standard: 'weth9';
  };
}

const CHAIN_REFRESH_BLOCK_TIME_RATIO = 0.3;
export const MIN_CHAIN_REFRESH_INTERVAL_MS = 1_000;

export const SUPPORTED_CHAINS: AppChain[] = [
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
      address: BSC_WBNB_ADDRESS,
      decimals: 18,
      standard: 'weth9',
    },
  },
  {
    id: 8453,
    key: 'base',
    name: 'Base',
    geckoNetwork: 'base',
    feeConfigVersion: '1',
    expectedBlockTimeMs: 2_000,
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    blockExplorerUrl: 'https://basescan.org',
    blockExplorerIconSrc: '/assets/chains/basescan-favicon.webp',
    multicall3Address: MULTICALL3_ADDRESS,
    wrappedNative: {
      symbol: 'WETH',
      address: BASE_WETH_ADDRESS,
      decimals: 18,
      standard: 'weth9',
    },
  },
  {
    id: 1,
    key: 'ethereum',
    name: 'Ethereum',
    geckoNetwork: 'eth',
    feeConfigVersion: '1',
    expectedBlockTimeMs: 12_000,
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    blockExplorerUrl: 'https://etherscan.io',
    multicall3Address: MULTICALL3_ADDRESS,
    wrappedNative: {
      symbol: 'WETH',
      address: ETHEREUM_WETH_ADDRESS,
      decimals: 18,
      standard: 'weth9',
    },
  },
  {
    id: 42161,
    key: 'arbitrum',
    name: 'Arbitrum One',
    geckoNetwork: 'arbitrum',
    feeConfigVersion: '1',
    expectedBlockTimeMs: 250,
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    blockExplorerUrl: 'https://arbiscan.io',
    blockExplorerIconSrc: '/assets/chains/arbitrum.svg',
    multicall3Address: MULTICALL3_ADDRESS,
    wrappedNative: {
      symbol: 'WETH',
      address: ARBITRUM_WETH_ADDRESS,
      decimals: 18,
      standard: 'weth9',
    },
  },
  {
    id: 860621,
    key: 'pgp',
    name: 'PGP',
    geckoNetwork: null,
    feeConfigVersion: '1',
    expectedBlockTimeMs: 3_000,
    supportsEip1559: false,
    transactionType: 'legacy',
    nativeCurrency: { name: 'PGA', symbol: 'PGA', decimals: 18 },
    blockExplorerUrl: 'https://pgp.elastos.io',
    blockExplorerIconSrc: '/assets/chains/pgp.svg',
    multicall3Address: PGP_MULTICALL3_ADDRESS,
    wrappedNative: {
      symbol: 'WPGA',
      address: PGP_WPGA_ADDRESS,
      decimals: 18,
      standard: 'weth9',
    },
  },
  {
    id: 196,
    key: 'xlayer',
    name: 'X Layer',
    geckoNetwork: 'x-layer',
    feeConfigVersion: '1',
    expectedBlockTimeMs: 1_000,
    nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 },
    blockExplorerUrl: 'https://www.oklink.com/zh-hans/x-layer/evm',
    blockExplorerIconSrc: '/assets/chains/xlayer.webp',
    multicall3Address: MULTICALL3_ADDRESS,
    wrappedNative: {
      symbol: 'WOKB',
      address: X_LAYER_WOKB_ADDRESS,
      decimals: 18,
      standard: 'weth9',
    },
  },
  {
    id: 4663,
    key: 'robinhood',
    name: 'Robinhood',
    geckoNetwork: 'robinhood',
    feeConfigVersion: '1',
    expectedBlockTimeMs: 100,
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    blockExplorerUrl: 'https://robinhoodchain.blockscout.com',
    blockExplorerIconSrc: '/assets/chains/robinhood.webp',
    multicall3Address: MULTICALL3_ADDRESS,
    wrappedNative: {
      symbol: 'WETH',
      address: ROBINHOOD_WETH_ADDRESS,
      decimals: 18,
      standard: 'weth9',
    },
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

export function deriveChainRefreshIntervalMs(expectedBlockTimeMs: number): number {
  return Math.max(
    MIN_CHAIN_REFRESH_INTERVAL_MS,
    Math.floor(expectedBlockTimeMs / CHAIN_REFRESH_BLOCK_TIME_RATIO),
  );
}

export function getChainRefreshIntervalMs(chainId: number): number {
  return deriveChainRefreshIntervalMs(getChain(chainId).expectedBlockTimeMs);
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
