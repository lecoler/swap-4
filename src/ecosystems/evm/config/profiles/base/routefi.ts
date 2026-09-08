import type { EvmRouteFiProfile } from '../../chain-registration';
import { EVM_SWAP_TRANSACTION_POLICY } from '../../swap-transaction-policy';

export const BASE_ROUTEFI_PROFILE = {
  chainId: 8453,
  accountSimulation: 'exact-input-net-output',
  contracts: {
    quoteEngine: '0xfE9A402B9684f0B1899CCc47C9A064B2D09CefD1',
    swapExecutor: '0xF497cD44341ECeb9127d5B63cf0823e34A7724F0',
  },
  defaultSlippageBps: 100,
  defaultDeadlineSeconds: EVM_SWAP_TRANSACTION_POLICY.defaultDeadlineSeconds,
} as const satisfies EvmRouteFiProfile<8453>;
