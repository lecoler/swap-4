import type { RouteFiOnchainConfig, RouteFiOnchainDisabledConfig } from './types';

const DEFAULT_DISABLED_REASON = 'RouteFi Onchain CA is not enabled on this chain';
// User-provided BSC deployment, verified by checksum, runtime bytecode and read-only calls.
// BscScan: https://bscscan.com/address/0x06185E1089f84a3cB274D7813aCaf80f3907E601
const BSC_ROUTEFI_QUOTE_ENGINE = '0x06185E1089f84a3cB274D7813aCaf80f3907E601';
// This address is both the swap target and ERC20 approval spender.
// BscScan: https://bscscan.com/address/0x3f0cd75a6ecC7dF498418CfaC58f6465fD62a7eD
const BSC_ROUTEFI_SWAP_EXECUTOR = '0x3f0cd75a6ecC7dF498418CfaC58f6465fD62a7eD';

const ROUTEFI_ONCHAIN_CONFIG: Record<number, RouteFiOnchainConfig> = {
  56: {
    enabled: true,
    chainId: 56,
    chainName: 'BNB Smart Chain',
    nativeCurrency: { name: 'BNB', symbol: 'BNB', decimals: 18 },
    contracts: {
      quoteEngine: BSC_ROUTEFI_QUOTE_ENGINE,
      swapExecutor: BSC_ROUTEFI_SWAP_EXECUTOR,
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
