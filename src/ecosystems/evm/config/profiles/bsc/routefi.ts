import type { EvmRouteFiProfile } from '../../chain-registration';
import { EVM_SWAP_TRANSACTION_POLICY } from '../../swap-transaction-policy';

export const BSC_ROUTEFI_PROFILE = {
  chainId: 56,
  contracts: {
    quoteEngine: '0x704E7698a6E50C896ED1b320dE1d9eFb14C81e95',
    swapExecutor: '0xCdC4ed21b5C3E9E9524C886501fA323EA1726eD6',
  },
  defaultSlippageBps: 100,
  defaultDeadlineSeconds: EVM_SWAP_TRANSACTION_POLICY.defaultDeadlineSeconds,
} as const satisfies EvmRouteFiProfile<56>;
