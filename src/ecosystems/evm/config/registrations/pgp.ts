import { getEvmChainDescriptor } from '../../../../config/evm-chains';
import { PGP_WPGA_ADDRESS } from '../chain-addresses';
import { isAggregatorChain } from '../../domains/swap-aggregator/chain-support';
import type { EvmChainRegistration } from '../chain-registration';

export const PGP_EVM_CHAIN_REGISTRATION = {
  core: {
    descriptor: getEvmChainDescriptor(860621),
    nativeCurrency: { name: 'PGA', symbol: 'PGA', decimals: 18 },
    expectedBlockTimeMs: 3_000,
    feeConfigVersion: '2',
    explorer: {
      url: 'https://pgp.elastos.io',
      iconSrc: '/assets/chains/pgp.svg',
    },
    wrappedNative: {
      symbol: 'WPGA',
      address: PGP_WPGA_ADDRESS,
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
      poolDetection: isAggregatorChain(860621),
      selectionFailurePolicy: isAggregatorChain(860621) ? 'block' : 'fallback',
      internalPools: [],
      marketFallback: 'strict-pair',
      riskDetection: false,
      kline: false,
      currentPrice: true,
    },
  },
  loaders: {
    tokenPrices: isAggregatorChain(860621) ? () => import('../../features/swap/modes/swap-aggregator/market-prices') : undefined,
    tokens: () =>
      import('../profiles/pgp/tokens').then((module) => module.PGP_TOKEN_PROFILE),
    gas: () =>
      import('../profiles/pgp/gas').then((module) => module.PGP_GAS_PROFILE),
    routeFi: () =>
      import('../profiles/pgp/routefi').then((module) => module.PGP_ROUTEFI_PROFILE),
    liquidity: () =>
      import('../profiles/pgp/liquidity').then(
        (module) => module.PGP_LIQUIDITY_PROFILE,
      ),
    handlerProfile: () =>
      import('../profiles/pgp/handler').then(
        (module) => module.PGP_HANDLER_PROFILE,
      ),
    selection: () => isAggregatorChain(860621)
      ? import('../../features/swap/modes/swap-aggregator/selection').then((module) => module.AGGREGATOR_ORDINARY_SELECTION_CAPABILITY)
      : import(
        '../../features/swap/orchestration/chain-capabilities/routefi-only-selection-capability',
      ).then((module) => module.ROUTEFI_ONLY_SELECTION_CAPABILITY),
    handlerStrategy: () =>
      import('../../features/swap/page/handler-tax-selection-runtime'),
  },
} as const satisfies EvmChainRegistration<860621>;
