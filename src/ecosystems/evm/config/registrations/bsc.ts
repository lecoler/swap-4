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
  loaders: {},
} as const satisfies EvmChainRegistration<56>;
