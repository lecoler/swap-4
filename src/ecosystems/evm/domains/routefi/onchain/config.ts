import type { RouteFiOnchainConfig, RouteFiOnchainDisabledConfig } from './types';

const DEFAULT_DISABLED_REASON = 'RouteFi Onchain CA is not enabled on this chain';
// User-provided BSC deployment, verified by checksum and non-empty runtime bytecode.
// BscScan: https://bscscan.com/address/0x6B95E50F280E60bd7B8547DAc0777C75DcF388E0
const BSC_ROUTEFI_QUOTE_ENGINE = '0x6B95E50F280E60bd7B8547DAc0777C75DcF388E0';
// This address is both the swap target and ERC20 approval spender.
// BscScan: https://bscscan.com/address/0xCdC4ed21b5C3E9E9524C886501fA323EA1726eD6
const BSC_ROUTEFI_SWAP_EXECUTOR = '0xCdC4ed21b5C3E9E9524C886501fA323EA1726eD6';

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
