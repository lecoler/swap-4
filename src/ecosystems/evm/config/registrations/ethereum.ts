import { ETHEREUM_WETH_ADDRESS } from '../chain-addresses';
import type { EvmChainRegistration } from '../chain-registration';

/**
 * Kept outside the production registry until the deployed Handler has received
 * and passed validation with its exact 0.0001 ETH tax sample.
 */
export const ETHEREUM_EVM_CHAIN_REGISTRATION = {
  core: {
    descriptor: {
      chainId: 1,
      key: 'ethereum',
      name: 'Ethereum',
      iconSrc: '/assets/chains/ethereum.png',
    },
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    expectedBlockTimeMs: 12_000,
    feeConfigVersion: '1',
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
      handler: 'route-aware',
      poolDetection: false,
      internalPools: [],
      marketFallback: 'highest-volume',
    },
  },
  loaders: {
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
    selection: () =>
      import(
        '../../features/swap/orchestration/chain-capabilities/routefi-only-selection-capability',
      ).then((module) => module.ROUTEFI_ONLY_SELECTION_CAPABILITY),
    handlerStrategy: () =>
      import('../../features/swap/page/handler-tax-selection-runtime'),
  },
} as const satisfies EvmChainRegistration<1>;
