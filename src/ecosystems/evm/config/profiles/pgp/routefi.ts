import type { EvmRouteFiProfile } from '../../chain-registration';
import { EVM_SWAP_TRANSACTION_POLICY } from '../../swap-transaction-policy';
import {
  PGP_CHAIN_ID,
  PGP_ROUTEFI_QUOTE_ENGINE_ADDRESS,
  PGP_ROUTEFI_SWAP_EXECUTOR_ADDRESS,
} from './addresses';

export const PGP_ROUTEFI_PROFILE = {
  chainId: PGP_CHAIN_ID,
  accountSimulation: 'exact-input-net-output',
  contracts: {
    quoteEngine: PGP_ROUTEFI_QUOTE_ENGINE_ADDRESS,
    swapExecutor: PGP_ROUTEFI_SWAP_EXECUTOR_ADDRESS,
  },
  defaultSlippageBps: 100,
  defaultDeadlineSeconds: EVM_SWAP_TRANSACTION_POLICY.defaultDeadlineSeconds,
} as const satisfies EvmRouteFiProfile<typeof PGP_CHAIN_ID>;
