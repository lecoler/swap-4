import type { EvmChainRegistration } from '../../chain-registration';
import { PGP_CHAIN_ID } from './addresses';
import { PGP_CORE_PROFILE } from './core';

export const PGP_CANDIDATE_REGISTRATION = {
  core: PGP_CORE_PROFILE,
  loaders: {
    tokens: () => import('./tokens').then((module) => module.PGP_TOKEN_PROFILE),
    gas: () => import('./gas').then((module) => module.PGP_GAS_PROFILE),
    routeFi: () => import('./routefi').then((module) => module.PGP_ROUTEFI_PROFILE),
    liquidity: () => import('./liquidity').then((module) => module.PGP_LIQUIDITY_PROFILE),
    selection: () =>
      import(
        '../../../features/swap/orchestration/chain-capabilities/routefi-only-selection-capability',
      ).then((module) => module.ROUTEFI_ONLY_SELECTION_CAPABILITY),
    // Handler loader is added only after the stable-anchor candidate exists.
  },
} as const satisfies EvmChainRegistration<typeof PGP_CHAIN_ID>;
