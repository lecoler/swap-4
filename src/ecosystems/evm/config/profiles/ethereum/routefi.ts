import type { EvmRouteFiProfile } from '../../chain-registration';
import { EVM_SWAP_TRANSACTION_POLICY } from '../../swap-transaction-policy';
import {
  ETHEREUM_ROUTEFI_QUOTE_ENGINE_ADDRESS,
  ETHEREUM_ROUTEFI_SWAP_EXECUTOR_ADDRESS,
} from './addresses';

export const ETHEREUM_ROUTEFI_PROFILE = {
  chainId: 1,
  accountSimulation: 'exact-input-net-output',
  contracts: {
    quoteEngine: ETHEREUM_ROUTEFI_QUOTE_ENGINE_ADDRESS,
    swapExecutor: ETHEREUM_ROUTEFI_SWAP_EXECUTOR_ADDRESS,
  },
  defaultSlippageBps: 100,
  defaultDeadlineSeconds: EVM_SWAP_TRANSACTION_POLICY.defaultDeadlineSeconds,
} as const satisfies EvmRouteFiProfile<1>;
