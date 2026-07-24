import type { EvmRouteFiProfile } from '../../chain-registration';
import {
  ARBITRUM_ROUTEFI_QUOTE_ENGINE_ADDRESS,
  ARBITRUM_ROUTEFI_SWAP_EXECUTOR_ADDRESS,
} from './addresses';

export const ARBITRUM_ROUTEFI_PROFILE = {
  chainId: 42161,
  contracts: {
    quoteEngine: ARBITRUM_ROUTEFI_QUOTE_ENGINE_ADDRESS,
    swapExecutor: ARBITRUM_ROUTEFI_SWAP_EXECUTOR_ADDRESS,
  },
  defaultSlippageBps: 100,
  defaultDeadlineSeconds: 300,
} as const satisfies EvmRouteFiProfile<42161>;
