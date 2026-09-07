import type { EvmRouteFiProfile } from '../../chain-registration';
import { EVM_SWAP_TRANSACTION_POLICY } from '../../swap-transaction-policy';
import {
  ROBINHOOD_CHAIN_ID,
  ROBINHOOD_ROUTEFI_QUOTE_ENGINE_ADDRESS,
  ROBINHOOD_ROUTEFI_SWAP_EXECUTOR_ADDRESS,
} from './addresses';

export const ROBINHOOD_ROUTEFI_PROFILE = {
  chainId: ROBINHOOD_CHAIN_ID,
  accountSimulation: 'exact-input-net-output',
  contracts: {
    quoteEngine: ROBINHOOD_ROUTEFI_QUOTE_ENGINE_ADDRESS,
    swapExecutor: ROBINHOOD_ROUTEFI_SWAP_EXECUTOR_ADDRESS,
  },
  defaultSlippageBps: 100,
  defaultDeadlineSeconds: EVM_SWAP_TRANSACTION_POLICY.defaultDeadlineSeconds,
} as const satisfies EvmRouteFiProfile<typeof ROBINHOOD_CHAIN_ID>;
