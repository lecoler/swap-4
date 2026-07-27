import type { EvmRouteFiProfile } from '../../chain-registration';
import { EVM_SWAP_TRANSACTION_POLICY } from '../../swap-transaction-policy';

export const BASE_ROUTEFI_PROFILE = {
  chainId: 8453,
  contracts: {
    quoteEngine: '0xad063692b5BfcB2482008af0736Fc3479622E5c8',
    swapExecutor: '0x351D9bD045917cF41DC9BEbb14fdB0cE9b76e4c3',
  },
  defaultSlippageBps: 100,
  defaultDeadlineSeconds: EVM_SWAP_TRANSACTION_POLICY.defaultDeadlineSeconds,
} as const satisfies EvmRouteFiProfile<8453>;
