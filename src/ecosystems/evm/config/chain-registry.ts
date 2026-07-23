import { isSelectableEvmChainId, type SelectableEvmChainId } from '../../../config/networks';
import type { EvmChainRegistration } from './chain-registration';

export type EvmChainRegistry = Readonly<{
  [TChainId in SelectableEvmChainId]: () => Promise<EvmChainRegistration<TChainId>>;
}>;

const EVM_CHAIN_REGISTRY = {
  56: () => import('./registrations/bsc').then((module) => module.BSC_EVM_CHAIN_REGISTRATION),
  8453: () => import('./registrations/base').then((module) => module.BASE_EVM_CHAIN_REGISTRATION),
  1: () =>
    import('./registrations/ethereum').then(
      (module) => module.ETHEREUM_EVM_CHAIN_REGISTRATION,
    ),
} as const;

const evmChainRegistryTypeCheck: EvmChainRegistry = EVM_CHAIN_REGISTRY;
void evmChainRegistryTypeCheck;

export type LoadedEvmChainRegistration<TChainId extends SelectableEvmChainId = SelectableEvmChainId> = {
  [TId in SelectableEvmChainId]: Awaited<ReturnType<(typeof EVM_CHAIN_REGISTRY)[TId]>>;
}[TChainId];

export function loadEvmChainRegistration<TChainId extends SelectableEvmChainId>(
  chainId: TChainId,
): Promise<LoadedEvmChainRegistration<TChainId>>;
export function loadEvmChainRegistration(chainId: number): Promise<LoadedEvmChainRegistration>;
export async function loadEvmChainRegistration(chainId: number): Promise<LoadedEvmChainRegistration> {
  if (!isSelectableEvmChainId(chainId)) {
    throw new Error(`Unsupported selectable EVM chain ${chainId}`);
  }
  return EVM_CHAIN_REGISTRY[chainId]();
}
