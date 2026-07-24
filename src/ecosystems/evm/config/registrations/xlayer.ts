import { getEvmChainDescriptor } from '../../../../config/evm-chains';
import { X_LAYER_WOKB_ADDRESS } from '../chain-addresses';
import type { EvmChainRegistration } from '../chain-registration';

export const X_LAYER_EVM_CHAIN_REGISTRATION = {
  core: {
    descriptor: getEvmChainDescriptor(196),
    nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 },
    expectedBlockTimeMs: 1_000,
    feeConfigVersion: '1',
    explorer: {
      url: 'https://www.oklink.com/zh-hans/x-layer/evm',
      iconSrc: '/assets/chains/xlayer.webp',
    },
    wrappedNative: {
      symbol: 'WOKB',
      address: X_LAYER_WOKB_ADDRESS,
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
      poolDetection: false,
      internalPools: [],
      marketFallback: 'strict-pair',
      riskDetection: true,
      kline: true,
      currentPrice: true,
    },
  },
  loaders: {
    tokens: () =>
      import('../profiles/xlayer/tokens').then(
        (module) => module.X_LAYER_TOKEN_PROFILE,
      ),
    gas: () =>
      import('../profiles/xlayer/gas').then(
        (module) => module.X_LAYER_GAS_PROFILE,
      ),
    routeFi: () =>
      import('../profiles/xlayer/routefi').then(
        (module) => module.X_LAYER_ROUTEFI_PROFILE,
      ),
    liquidity: () =>
      import('../profiles/xlayer/liquidity').then(
        (module) => module.X_LAYER_LIQUIDITY_PROFILE,
      ),
    handlerProfile: () =>
      import('../profiles/xlayer/handler').then(
        (module) => module.X_LAYER_HANDLER_PROFILE,
      ),
    selection: () =>
      import(
        '../../features/swap/orchestration/chain-capabilities/routefi-only-selection-capability',
      ).then((module) => module.ROUTEFI_ONLY_SELECTION_CAPABILITY),
    handlerStrategy: () =>
      import('../../features/swap/page/handler-tax-selection-runtime'),
  },
} as const satisfies EvmChainRegistration<196>;
