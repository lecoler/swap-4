import { getEvmChainDescriptor } from '../../../../config/evm-chains';
import { ROBINHOOD_WETH_ADDRESS } from '../chain-addresses';
import type { EvmChainRegistration } from '../chain-registration';
import { ROBINHOOD_MARKET_DEPLOYMENT } from '../../domains/swap-aggregator/deployments/robinhood-markets';

export const ROBINHOOD_EVM_CHAIN_REGISTRATION = {
  core: {
    descriptor: getEvmChainDescriptor(4663),
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    expectedBlockTimeMs: 100,
    feeConfigVersion: '1',
    explorer: {
      url: 'https://robinhoodchain.blockscout.com',
      iconSrc: '/assets/chains/robinhood.webp',
    },
    wrappedNative: {
      symbol: 'WETH',
      address: ROBINHOOD_WETH_ADDRESS,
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
      poolDetection: Boolean(ROBINHOOD_MARKET_DEPLOYMENT),
      selectionFailurePolicy: ROBINHOOD_MARKET_DEPLOYMENT ? 'block' : 'fallback',
      internalPools: [],
      marketFallback: 'highest-volume',
      riskDetection: true,
      kline: true,
      currentPrice: true,
    },
  },
  loaders: {
    tokenPrices: ROBINHOOD_MARKET_DEPLOYMENT ? () => import('../../features/swap/modes/swap-aggregator/market-prices') : undefined,
    tokens: () =>
      import('../profiles/robinhood/tokens').then(
        (module) => module.ROBINHOOD_TOKEN_PROFILE,
      ),
    gas: () =>
      import('../profiles/robinhood/gas').then(
        (module) => module.ROBINHOOD_GAS_PROFILE,
      ),
    routeFi: () =>
      import('../profiles/robinhood/routefi').then(
        (module) => module.ROBINHOOD_ROUTEFI_PROFILE,
      ),
    liquidity: () =>
      import('../profiles/robinhood/liquidity').then(
        (module) => module.ROBINHOOD_LIQUIDITY_PROFILE,
      ),
    handlerProfile: () =>
      import('../profiles/robinhood/handler').then(
        (module) => module.ROBINHOOD_HANDLER_PROFILE,
      ),
    selection: () => ROBINHOOD_MARKET_DEPLOYMENT
      ? import('../../features/swap/modes/swap-aggregator/selection').then((module) => module.AGGREGATOR_SELECTION_CAPABILITY)
      :
      import(
        '../../features/swap/orchestration/chain-capabilities/routefi-only-selection-capability',
      ).then((module) => module.ROUTEFI_ONLY_SELECTION_CAPABILITY),
    handlerStrategy: () =>
      import('../../features/swap/page/handler-tax-selection-runtime'),
  },
} as const satisfies EvmChainRegistration<4663>;
