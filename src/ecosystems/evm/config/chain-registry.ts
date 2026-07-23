import { isSelectableEvmChainId, type SelectableEvmChainId } from '../../../config/networks';
import type { EvmChainRegistration } from './chain-registration';

export type EvmChainRegistry = Readonly<{
  [TChainId in SelectableEvmChainId]: () => Promise<EvmChainRegistration<TChainId>>;
}>;

const EVM_CHAIN_REGISTRY = {
  56: () => import('./registrations/bsc').then((module) => module.BSC_EVM_CHAIN_REGISTRATION),
  8453: () => import('./registrations/base').then((module) => module.BASE_EVM_CHAIN_REGISTRATION),
} satisfies EvmChainRegistry;

export function loadEvmChainRegistration<TChainId extends SelectableEvmChainId>(
  chainId: TChainId,
): Promise<EvmChainRegistration<TChainId>>;
export function loadEvmChainRegistration(chainId: number): Promise<EvmChainRegistration>;
export async function loadEvmChainRegistration(chainId: number): Promise<EvmChainRegistration> {
  if (!isSelectableEvmChainId(chainId)) {
    throw new Error(`Unsupported selectable EVM chain ${chainId}`);
  }
  return EVM_CHAIN_REGISTRY[chainId]();
}
