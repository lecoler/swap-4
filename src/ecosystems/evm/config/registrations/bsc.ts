import { getEvmChainDescriptor } from '../../../../config/evm-chains';
import { BSC_WBNB_ADDRESS } from '../chain-addresses';
import type { EvmChainRegistration } from '../chain-registration';
import { isAggregatorChain } from '../../domains/swap-aggregator/chain-support';

export const BSC_EVM_CHAIN_REGISTRATION = {
  core: {
    descriptor: getEvmChainDescriptor(56),
    nativeCurrency: { name: 'BNB', symbol: 'BNB', decimals: 18 },
    expectedBlockTimeMs: 450,
    feeConfigVersion: '9',
    explorer: { url: 'https://bscscan.com' },
    wrappedNative: {
      symbol: 'WBNB',
      address: BSC_WBNB_ADDRESS,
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
      handler: 'legacy',
      poolDetection: true,
      selectionFailurePolicy: isAggregatorChain(56) ? 'block' : 'fallback',
      internalPools: ['fourmeme', 'flap', 'openfour', 'cheese'],
      marketFallback: 'strict-pair',
      riskDetection: true,
      kline: true,
      currentPrice: true,
    },
  },
  loaders: {
    tokenPrices: isAggregatorChain(56) ? () => import('../../features/swap/modes/swap-aggregator/market-prices') : undefined,
    tokens: () => import('../profiles/bsc/tokens').then((module) => module.BSC_TOKEN_PROFILE),
    gas: () => import('../profiles/bsc/gas').then((module) => module.BSC_GAS_PROFILE),
    routeFi: () => import('../profiles/bsc/routefi').then((module) => module.BSC_ROUTEFI_PROFILE),
    unified: () => import('../../domains/unified/chains/bsc/profile')
      .then((module) => module.BSC_UNIFIED_V7_PROFILE),
    internalMarketAggregator: () => import('../profiles/bsc/internal-market-aggregator')
      .then((module) => module.BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE),
    liquidity: () => import('../profiles/bsc/liquidity').then((module) => module.BSC_LIQUIDITY_PROFILE),
    handlerProfile: () => import('../profiles/bsc/handler').then((module) => module.BSC_HANDLER_PROFILE),
    selection: () => isAggregatorChain(56)
      ? import('../../features/swap/modes/swap-aggregator/selection').then((module) => module.AGGREGATOR_SELECTION_CAPABILITY)
      : import(
      '../../features/swap/orchestration/chain-capabilities/bsc-selection-capability',
    ).then((module) => module.BSC_SELECTION_CAPABILITY),
    handlerStrategy: () => import('../../features/swap/page/handler-tax-selection-runtime'),
  },
} as const satisfies EvmChainRegistration<56>;
