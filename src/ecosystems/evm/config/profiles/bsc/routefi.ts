import type { EvmRouteFiProfile } from '../../chain-registration';
import { EVM_SWAP_TRANSACTION_POLICY } from '../../swap-transaction-policy';

// User-provided deployment; EIP-55 checksum and non-empty BSC runtime verified on 2026-08-13.
// Explorer: https://bscscan.com/address/0xFfb3342C7f9d652ba94dC3828dAe522A36833Be7
export const BSC_ROUTEFI_SWAP_EXECUTOR_ADDRESS =
  '0xFfb3342C7f9d652ba94dC3828dAe522A36833Be7' as const;

export const BSC_ROUTEFI_PROFILE = {
  chainId: 56,
  contracts: {
    quoteEngine: '0x2c4d3753396133b928115d3f77E5E616bCB93eAa',
    swapExecutor: BSC_ROUTEFI_SWAP_EXECUTOR_ADDRESS,
  },
  defaultSlippageBps: 100,
  defaultDeadlineSeconds: EVM_SWAP_TRANSACTION_POLICY.defaultDeadlineSeconds,
} as const satisfies EvmRouteFiProfile<56>;
