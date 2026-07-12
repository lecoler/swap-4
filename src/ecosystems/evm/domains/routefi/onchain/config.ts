import type { RouteFiOnchainConfig, RouteFiOnchainDisabledConfig } from './types';

const DEFAULT_DISABLED_REASON = 'RouteFi Onchain CA is not enabled on this chain';

const ROUTEFI_ONCHAIN_CONFIG: Record<number, RouteFiOnchainConfig> = {
  56: {
    enabled: true,
    chainId: 56,
    chainName: 'BNB Smart Chain',
    nativeCurrency: { name: 'BNB', symbol: 'BNB', decimals: 18 },
    contracts: {
      quoteEngine: '0x8dB0b1525c301e9b2D5766f8D29d62AAdfcEeCe0',
      swapExecutor: '0x0890ee5C3B1B3A3ba5f60f849acD9aCE6e5eC564',
    },
    defaultSlippageBps: 100,
    defaultDeadlineSeconds: 300,
  },
  1: {
    enabled: false,
    chainId: 1,
    chainName: 'Ethereum',
    reason: DEFAULT_DISABLED_REASON,
  },
  8453: {
    enabled: false,
    chainId: 8453,
    chainName: 'Base',
    reason: DEFAULT_DISABLED_REASON,
  },
  196: {
    enabled: false,
    chainId: 196,
    chainName: 'XLayer',
    reason: DEFAULT_DISABLED_REASON,
  },
};

export function getRouteFiOnchainConfig(chainId: number): RouteFiOnchainConfig {
  return ROUTEFI_ONCHAIN_CONFIG[chainId] ?? createDisabledConfig(chainId);
}

function createDisabledConfig(chainId: number): RouteFiOnchainDisabledConfig {
  return {
    enabled: false,
    chainId,
    reason: DEFAULT_DISABLED_REASON,
  };
}

