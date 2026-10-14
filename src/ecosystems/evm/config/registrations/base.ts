import { getEvmChainDescriptor } from '../../../../config/evm-chains';
import { BASE_WETH_ADDRESS } from '../chain-addresses';
import type { EvmChainRegistration } from '../chain-registration';
import { isAggregatorChain } from '../../domains/swap-aggregator/chain-support';

export const BASE_EVM_CHAIN_REGISTRATION = {
  core: {
    descriptor: getEvmChainDescriptor(8453),
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    expectedBlockTimeMs: 2_000,
    feeConfigVersion: '2',
    explorer: {
      url: 'https://basescan.org',
      iconSrc: '/assets/chains/basescan-favicon.webp',
    },
    wrappedNative: {
      symbol: 'WETH',
      address: BASE_WETH_ADDRESS,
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
      poolDetection: isAggregatorChain(8453),
      selectionFailurePolicy: isAggregatorChain(8453) ? 'block' : 'fallback',
      internalPools: [],
      marketFallback: 'highest-volume',
      riskDetection: true,
      kline: true,
      currentPrice: true,
    },
  },
  loaders: {
    tokenPrices: isAggregatorChain(8453) ? () => import('../../features/swap/modes/swap-aggregator/market-prices') : undefined,
    tokens: () => import('../profiles/base/tokens').then((module) => module.BASE_TOKEN_PROFILE),
    gas: () => import('../profiles/base/gas').then((module) => module.BASE_GAS_PROFILE),
    routeFi: () => import('../profiles/base/routefi').then((module) => module.BASE_ROUTEFI_PROFILE),
    liquidity: () => import('../profiles/base/liquidity').then((module) => module.BASE_LIQUIDITY_PROFILE),
    handlerProfile: () => import('../profiles/base/handler').then((module) => module.BASE_HANDLER_PROFILE),
    selection: () => isAggregatorChain(8453)
      ? import('../../features/swap/modes/swap-aggregator/selection').then((module) => module.AGGREGATOR_ORDINARY_SELECTION_CAPABILITY)
      : import(
      '../../features/swap/orchestration/chain-capabilities/routefi-only-selection-capability',
    ).then((module) => module.ROUTEFI_ONLY_SELECTION_CAPABILITY),
    handlerStrategy: () => import('../../features/swap/page/handler-tax-selection-runtime'),
  },
} as const satisfies EvmChainRegistration<8453>;
