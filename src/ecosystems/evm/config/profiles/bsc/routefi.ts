import type { EvmRouteFiProfile } from '../../chain-registration';
import { EVM_SWAP_TRANSACTION_POLICY } from '../../swap-transaction-policy';

// User-provided deployment; EIP-55 checksum, non-empty BSC runtime, fixed-route selectors,
// and non-proxy EIP-1967 slots verified on 2026-08-13.
// Explorer: https://bscscan.com/address/0x5676367988904FDc749ADC994686Bbb1DB2e2184
export const BSC_ROUTEFI_SWAP_EXECUTOR_ADDRESS =
  '0x5676367988904FDc749ADC994686Bbb1DB2e2184' as const;

export const BSC_ROUTEFI_PROFILE = {
  chainId: 56,
  accountSimulation: 'exact-input-net-output',
  contracts: {
    quoteEngine: '0x2c4d3753396133b928115d3f77E5E616bCB93eAa',
    swapExecutor: BSC_ROUTEFI_SWAP_EXECUTOR_ADDRESS,
  },
  defaultSlippageBps: 100,
  defaultDeadlineSeconds: EVM_SWAP_TRANSACTION_POLICY.defaultDeadlineSeconds,
} as const satisfies EvmRouteFiProfile<56>;
