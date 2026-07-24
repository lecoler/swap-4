import type { EvmRouteFiProfile } from '../../chain-registration';
import {
  PGP_CHAIN_ID,
  PGP_ROUTEFI_QUOTE_ENGINE_ADDRESS,
  PGP_ROUTEFI_SWAP_EXECUTOR_ADDRESS,
} from './addresses';

export const PGP_ROUTEFI_PROFILE = {
  chainId: PGP_CHAIN_ID,
  contracts: {
    quoteEngine: PGP_ROUTEFI_QUOTE_ENGINE_ADDRESS,
    swapExecutor: PGP_ROUTEFI_SWAP_EXECUTOR_ADDRESS,
  },
  defaultSlippageBps: 100,
  defaultDeadlineSeconds: 300,
} as const satisfies EvmRouteFiProfile<typeof PGP_CHAIN_ID>;
