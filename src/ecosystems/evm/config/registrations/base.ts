import { getEvmChainDescriptor } from '../../../../config/evm-chains';
import type { EvmChainRegistration } from '../chain-registration';

export const BASE_EVM_CHAIN_REGISTRATION = {
  core: {
    descriptor: getEvmChainDescriptor(8453),
    capabilities: {
      routeFi: true,
      handler: 'route-aware',
      poolDetection: false,
      internalPools: [],
      marketFallback: 'highest-volume',
    },
  },
  loaders: {
    selection: () => import(
      '../../features/swap/orchestration/chain-capabilities/base-selection-capability',
    ).then((module) => module.BASE_SELECTION_CAPABILITY),
    handler: () => import('../../features/swap/page/handler-tax-selection-runtime'),
  },
} as const satisfies EvmChainRegistration<8453>;
