import { getEvmChainDescriptor } from '../../../../config/evm-chains';
import type { EvmChainRegistration } from '../chain-registration';

export const BSC_EVM_CHAIN_REGISTRATION = {
  core: {
    descriptor: getEvmChainDescriptor(56),
    capabilities: {
      routeFi: true,
      handler: 'legacy',
      poolDetection: true,
      internalPools: ['fourmeme', 'flap', 'openfour'],
      marketFallback: 'strict-pair',
    },
  },
  loaders: {
    selection: () => import(
      '../../features/swap/orchestration/chain-capabilities/bsc-selection-capability',
    ).then((module) => module.BSC_SELECTION_CAPABILITY),
    handler: () => import('../../features/swap/page/handler-tax-selection-runtime'),
  },
} as const satisfies EvmChainRegistration<56>;
