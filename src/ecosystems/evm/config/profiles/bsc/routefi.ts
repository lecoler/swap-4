import type { EvmRouteFiProfile } from '../../chain-registration';
import { EVM_SWAP_TRANSACTION_POLICY } from '../../swap-transaction-policy';

export const BSC_ROUTEFI_PROFILE = {
  chainId: 56,
  contracts: {
    quoteEngine: '0x2c4d3753396133b928115d3f77E5E616bCB93eAa',
    swapExecutor: '0x7DFF5d775C1cAf95797F465fc09E1982F87a59e9',
  },
  defaultSlippageBps: 100,
  defaultDeadlineSeconds: EVM_SWAP_TRANSACTION_POLICY.defaultDeadlineSeconds,
} as const satisfies EvmRouteFiProfile<56>;
