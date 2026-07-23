import type { EvmRouteFiProfile } from '../../chain-registration';
import {
  ETHEREUM_ROUTEFI_QUOTE_ENGINE_ADDRESS,
  ETHEREUM_ROUTEFI_SWAP_EXECUTOR_ADDRESS,
} from './addresses';

export const ETHEREUM_ROUTEFI_PROFILE = {
  chainId: 1,
  contracts: {
    quoteEngine: ETHEREUM_ROUTEFI_QUOTE_ENGINE_ADDRESS,
    swapExecutor: ETHEREUM_ROUTEFI_SWAP_EXECUTOR_ADDRESS,
  },
  defaultSlippageBps: 100,
  defaultDeadlineSeconds: 300,
} as const satisfies EvmRouteFiProfile<1>;
