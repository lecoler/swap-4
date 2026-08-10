import type { EvmRouteFiProfile } from '../../chain-registration';
import { EVM_SWAP_TRANSACTION_POLICY } from '../../swap-transaction-policy';

export const BSC_ROUTEFI_PROFILE = {
  chainId: 56,
  contracts: {
    quoteEngine: '0x68e4DeA4fEFaed2c55BD0fDb74A03bE1c263ffad',
    swapExecutor: '0xccb3bf1076c8CFe575D94D2AfA923fd0AB862396',
  },
  defaultSlippageBps: 100,
  defaultDeadlineSeconds: EVM_SWAP_TRANSACTION_POLICY.defaultDeadlineSeconds,
} as const satisfies EvmRouteFiProfile<56>;
