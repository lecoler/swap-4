import type { RouteFiOnchainConfig, RouteFiOnchainDisabledConfig } from './types';

const DEFAULT_DISABLED_REASON = 'RouteFi Onchain CA is not enabled on this chain';
// User-provided BSC deployment, verified by checksum and non-empty runtime bytecode.
// BscScan: https://bscscan.com/address/0x704E7698a6E50C896ED1b320dE1d9eFb14C81e95
const BSC_ROUTEFI_QUOTE_ENGINE = '0x704E7698a6E50C896ED1b320dE1d9eFb14C81e95';
// This address is both the swap target and ERC20 approval spender.
// BscScan: https://bscscan.com/address/0xCdC4ed21b5C3E9E9524C886501fA323EA1726eD6
const BSC_ROUTEFI_SWAP_EXECUTOR = '0xCdC4ed21b5C3E9E9524C886501fA323EA1726eD6';
// User-provided Base deployment; checksum and runtime code were verified on two Base RPCs on 2026-07-22.
// BaseScan: https://basescan.org/address/0xad063692b5BfcB2482008af0736Fc3479622E5c8
const BASE_ROUTEFI_QUOTE_ENGINE = '0xad063692b5BfcB2482008af0736Fc3479622E5c8';
// This user-provided address is both the Base swap target and ERC20 approval spender.
// BaseScan: https://basescan.org/address/0x351D9bD045917cF41DC9BEbb14fdB0cE9b76e4c3
const BASE_ROUTEFI_SWAP_EXECUTOR = '0x351D9bD045917cF41DC9BEbb14fdB0cE9b76e4c3';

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
  8453: {
    enabled: true,
    chainId: 8453,
    chainName: 'Base',
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    contracts: {
      quoteEngine: BASE_ROUTEFI_QUOTE_ENGINE,
      swapExecutor: BASE_ROUTEFI_SWAP_EXECUTOR,
    },
    defaultSlippageBps: 100,
    defaultDeadlineSeconds: 300,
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
