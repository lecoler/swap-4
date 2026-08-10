import type { EvmRouteFiProfile } from '../../chain-registration';
import { EVM_SWAP_TRANSACTION_POLICY } from '../../swap-transaction-policy';

export const BSC_ROUTEFI_PROFILE = {
  chainId: 56,
  contracts: {
    quoteEngine: '0x3FE06729DCD5C5511816CeA7D70D9b1158197280',
    swapExecutor: '0x9120704eC1BB8c4A003a6C4ff2F5121A185a62cc',
  },
  defaultSlippageBps: 100,
  defaultDeadlineSeconds: EVM_SWAP_TRANSACTION_POLICY.defaultDeadlineSeconds,
} as const satisfies EvmRouteFiProfile<56>;
