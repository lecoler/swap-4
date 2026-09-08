import type { EvmRouteFiProfile } from '../../chain-registration';
import { EVM_SWAP_TRANSACTION_POLICY } from '../../swap-transaction-policy';
import {
  ARBITRUM_ROUTEFI_QUOTE_ENGINE_ADDRESS,
  ARBITRUM_ROUTEFI_SWAP_EXECUTOR_ADDRESS,
} from './addresses';

export const ARBITRUM_ROUTEFI_PROFILE = {
  chainId: 42161,
  accountSimulation: 'exact-input-net-output',
  contracts: {
    quoteEngine: ARBITRUM_ROUTEFI_QUOTE_ENGINE_ADDRESS,
    swapExecutor: ARBITRUM_ROUTEFI_SWAP_EXECUTOR_ADDRESS,
  },
  defaultSlippageBps: 100,
  defaultDeadlineSeconds: EVM_SWAP_TRANSACTION_POLICY.defaultDeadlineSeconds,
} as const satisfies EvmRouteFiProfile<42161>;
