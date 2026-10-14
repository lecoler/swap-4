import { getEvmChainDescriptor } from '../../../../config/evm-chains';
import { ETHEREUM_WETH_ADDRESS } from '../chain-addresses';
import type { EvmChainRegistration } from '../chain-registration';
import { isAggregatorChain } from '../../domains/swap-aggregator/chain-support';

export const ETHEREUM_EVM_CHAIN_REGISTRATION = {
  core: {
    descriptor: getEvmChainDescriptor(1),
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    expectedBlockTimeMs: 12_000,
    feeConfigVersion: '2',
    explorer: { url: 'https://etherscan.io' },
    wrappedNative: {
      symbol: 'WETH',
      address: ETHEREUM_WETH_ADDRESS,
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
      // Use the registered ordinary-market capability; it adds no classification RPC.
      poolDetection: isAggregatorChain(1),
      selectionFailurePolicy: isAggregatorChain(1) ? 'block' : 'fallback',
      internalPools: [],
      marketFallback: 'highest-volume',
      riskDetection: true,
      kline: true,
      currentPrice: true,
    },
  },
  loaders: {
    tokenPrices: isAggregatorChain(1) ? () => import('../../features/swap/modes/swap-aggregator/market-prices') : undefined,
    tokens: () =>
      import('../profiles/ethereum/tokens').then((module) => module.ETHEREUM_TOKEN_PROFILE),
    gas: () =>
      import('../profiles/ethereum/gas').then((module) => module.ETHEREUM_GAS_PROFILE),
    routeFi: () =>
      import('../profiles/ethereum/routefi').then((module) => module.ETHEREUM_ROUTEFI_PROFILE),
    liquidity: () =>
      import('../profiles/ethereum/liquidity').then(
        (module) => module.ETHEREUM_LIQUIDITY_PROFILE,
      ),
    handlerProfile: () =>
      import('../profiles/ethereum/handler').then(
        (module) => module.ETHEREUM_HANDLER_PROFILE,
      ),
    selection: () => isAggregatorChain(1)
      ? import('../../features/swap/modes/swap-aggregator/selection').then((module) => module.AGGREGATOR_ORDINARY_SELECTION_CAPABILITY)
      :
      import(
        '../../features/swap/orchestration/chain-capabilities/routefi-only-selection-capability',
      ).then((module) => module.ROUTEFI_ONLY_SELECTION_CAPABILITY),
    handlerStrategy: () =>
      import('../../features/swap/page/handler-tax-selection-runtime'),
  },
} as const satisfies EvmChainRegistration<1>;
