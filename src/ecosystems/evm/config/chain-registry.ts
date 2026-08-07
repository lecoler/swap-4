import { isSelectableEvmChainId, type SelectableEvmChainId } from '../../../config/networks';
import type { EvmChainRegistration } from './chain-registration';

export type EvmChainRegistry = Readonly<{
  [TChainId in SelectableEvmChainId]: {
    readonly loadRegistration: () => Promise<EvmChainRegistration<TChainId>>;
    readonly preloadProfileChunk: () => Promise<unknown>;
  };
}>;

const EVM_CHAIN_REGISTRY = {
  56: {
    loadRegistration: () => import('./registrations/bsc').then((module) => module.BSC_EVM_CHAIN_REGISTRATION),
    preloadProfileChunk: () => import('./profiles/bsc/gas'),
  },
  8453: {
    loadRegistration: () => import('./registrations/base').then((module) => module.BASE_EVM_CHAIN_REGISTRATION),
    preloadProfileChunk: () => import('./profiles/base/gas'),
  },
  1: {
    loadRegistration: () =>
      import('./registrations/ethereum').then(
        (module) => module.ETHEREUM_EVM_CHAIN_REGISTRATION,
      ),
    preloadProfileChunk: () => import('./profiles/ethereum/gas'),
  },
  42161: {
    loadRegistration: () =>
      import('./registrations/arbitrum').then(
        (module) => module.ARBITRUM_EVM_CHAIN_REGISTRATION,
      ),
    preloadProfileChunk: () => import('./profiles/arbitrum/gas'),
  },
  860621: {
    loadRegistration: () =>
      import('./registrations/pgp').then(
        (module) => module.PGP_EVM_CHAIN_REGISTRATION,
      ),
    preloadProfileChunk: () => import('./profiles/pgp/gas'),
  },
  196: {
    loadRegistration: () =>
      import('./registrations/xlayer').then(
        (module) => module.X_LAYER_EVM_CHAIN_REGISTRATION,
      ),
    preloadProfileChunk: () => import('./profiles/xlayer/gas'),
  },
  4663: {
    loadRegistration: () =>
      import('./registrations/robinhood').then(
        (module) => module.ROBINHOOD_EVM_CHAIN_REGISTRATION,
      ),
    preloadProfileChunk: () => import('./profiles/robinhood/gas'),
  },
} as const;

const evmChainRegistryTypeCheck: EvmChainRegistry = EVM_CHAIN_REGISTRY;
void evmChainRegistryTypeCheck;

export type LoadedEvmChainRegistration<TChainId extends SelectableEvmChainId = SelectableEvmChainId> = {
  [TId in SelectableEvmChainId]: Awaited<ReturnType<(typeof EVM_CHAIN_REGISTRY)[TId]['loadRegistration']>>;
}[TChainId];

export function loadEvmChainRegistration<TChainId extends SelectableEvmChainId>(
  chainId: TChainId,
): Promise<LoadedEvmChainRegistration<TChainId>>;
export function loadEvmChainRegistration(chainId: number): Promise<LoadedEvmChainRegistration>;
export async function loadEvmChainRegistration(chainId: number): Promise<LoadedEvmChainRegistration> {
  if (!isSelectableEvmChainId(chainId)) {
    throw new Error(`Unsupported selectable EVM chain ${chainId}`);
  }
  return EVM_CHAIN_REGISTRY[chainId].loadRegistration();
}

export function preloadEvmChainProfileChunk(chainId: number): Promise<unknown> {
  if (!isSelectableEvmChainId(chainId)) {
    return Promise.reject(new Error(`Unsupported selectable EVM chain ${chainId}`));
  }
  return EVM_CHAIN_REGISTRY[chainId].preloadProfileChunk();
}
