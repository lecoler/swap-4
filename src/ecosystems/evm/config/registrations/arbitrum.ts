import { getEvmChainDescriptor } from '../../../../config/evm-chains';
import { ARBITRUM_WETH_ADDRESS } from '../chain-addresses';
import type { EvmChainRegistration } from '../chain-registration';

export const ARBITRUM_EVM_CHAIN_REGISTRATION = {
  core: {
    descriptor: getEvmChainDescriptor(42161),
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    expectedBlockTimeMs: 250,
    feeConfigVersion: '2',
    explorer: {
      url: 'https://arbiscan.io',
      iconSrc: '/assets/chains/arbitrum.svg',
    },
    wrappedNative: {
      symbol: 'WETH',
      address: ARBITRUM_WETH_ADDRESS,
      decimals: 18,
      standard: 'weth9',
    },
    rpcPolicy: {
      endpointSource: 'rpc-json',
      startupSelection: 'primary-only',
      fullSelection: 'idle-after-primary-content',
    },
    capabilities: {
      routeFi: true,
      handler: 'internal-anchor',
      poolDetection: true,
      selectionFailurePolicy: 'block',
      internalPools: [],
      marketFallback: 'highest-volume',
      riskDetection: true,
      kline: true,
      currentPrice: true,
    },
  },
  loaders: {
    tokenPrices: () => import('../../features/swap/modes/swap-aggregator/market-prices'),
    tokens: () =>
      import('../profiles/arbitrum/tokens').then((module) => module.ARBITRUM_TOKEN_PROFILE),
    gas: () =>
      import('../profiles/arbitrum/gas').then((module) => module.ARBITRUM_GAS_PROFILE),
    routeFi: () =>
      import('../profiles/arbitrum/routefi').then((module) => module.ARBITRUM_ROUTEFI_PROFILE),
    liquidity: () =>
      import('../profiles/arbitrum/liquidity').then(
        (module) => module.ARBITRUM_LIQUIDITY_PROFILE,
      ),
    handlerProfile: () =>
      import('../profiles/arbitrum/handler').then(
        (module) => module.ARBITRUM_HANDLER_PROFILE,
      ),
    selection: () => import('../../features/swap/modes/swap-aggregator/selection').then((module) => module.AGGREGATOR_ORDINARY_SELECTION_CAPABILITY),
  },
} as const satisfies EvmChainRegistration<42161>;
