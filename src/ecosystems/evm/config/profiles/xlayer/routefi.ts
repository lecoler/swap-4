import type { EvmRouteFiProfile } from '../../chain-registration';
import { EVM_SWAP_TRANSACTION_POLICY } from '../../swap-transaction-policy';
import {
  X_LAYER_CHAIN_ID,
  X_LAYER_DYORSWAP_VENUE_KEY,
  X_LAYER_POTATOSWAP_VENUE_KEY,
  X_LAYER_QUICKSWAP_VENUE_KEY,
  X_LAYER_ROUTEFI_QUOTE_ENGINE_ADDRESS,
  X_LAYER_ROUTEFI_SWAP_EXECUTOR_ADDRESS,
  X_LAYER_UNISWAP_V3_VENUE_KEY,
} from './addresses';

export const X_LAYER_ROUTEFI_PROFILE = {
  chainId: X_LAYER_CHAIN_ID,
  accountSimulation: 'exact-input-net-output',
  contracts: {
    quoteEngine: X_LAYER_ROUTEFI_QUOTE_ENGINE_ADDRESS,
    swapExecutor: X_LAYER_ROUTEFI_SWAP_EXECUTOR_ADDRESS,
  },
  defaultSlippageBps: 100,
  defaultDeadlineSeconds: EVM_SWAP_TRANSACTION_POLICY.defaultDeadlineSeconds,
  venueMetadata: {
    [X_LAYER_POTATOSWAP_VENUE_KEY]: {
      label: 'PotatoSwap V2',
      iconSrc: '/assets/pools/potatoswap.webp',
    },
    [X_LAYER_DYORSWAP_VENUE_KEY]: {
      label: 'DYORSwap V2',
      iconSrc: '/assets/pools/dyorswap.webp',
    },
    [X_LAYER_QUICKSWAP_VENUE_KEY]: {
      label: 'QuickSwap Algebra V3',
      iconSrc: '/assets/pools/quickswap.webp',
    },
    [X_LAYER_UNISWAP_V3_VENUE_KEY]: {
      label: 'Uniswap V3',
      iconSrc: '/assets/pools/uniswapv3.webp',
    },
  },
  unknownVenueLabel: '交易路径',
} as const satisfies EvmRouteFiProfile<typeof X_LAYER_CHAIN_ID>;
