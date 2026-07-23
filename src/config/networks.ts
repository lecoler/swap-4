import {
  EVM_CHAIN_DESCRIPTORS,
  type EvmChainDescriptor,
  type SelectableEvmChainId,
} from './evm-chains';

export type NetworkKind = 'evm' | 'solana';

interface SelectableNetworkBase {
  readonly key: string;
  readonly name: string;
  readonly iconSrc: string;
  readonly networkKind: NetworkKind;
}

export interface SelectableEvmNetwork extends SelectableNetworkBase, EvmChainDescriptor {
  networkKind: 'evm';
}

export interface SelectableSolanaNetwork extends SelectableNetworkBase {
  networkKind: 'solana';
}

export type SelectableNetwork = SelectableEvmNetwork | SelectableSolanaNetwork;

export const SOLANA_CHAIN_ICON_SRC = '/assets/chains/sol.svg';

export const SELECTABLE_NETWORKS: SelectableNetwork[] = [
  ...EVM_CHAIN_DESCRIPTORS.map((descriptor) => ({
    ...descriptor,
    networkKind: 'evm' as const,
  })),
  {
    networkKind: 'solana',
    key: 'solana',
    name: 'Solana',
    iconSrc: SOLANA_CHAIN_ICON_SRC,
  },
];

export function getSelectableNetworks(networks: SelectableNetwork[] = SELECTABLE_NETWORKS): SelectableNetwork[] {
  return [...networks];
}

export function getSelectableEvmNetworks(networks: SelectableNetwork[] = SELECTABLE_NETWORKS): SelectableEvmNetwork[] {
  return getSelectableNetworks(networks).filter((network): network is SelectableEvmNetwork => network.networkKind === 'evm');
}

export function getSelectableEvmChainIds(networks: SelectableNetwork[] = SELECTABLE_NETWORKS): number[] {
  return getSelectableEvmNetworks(networks).map((network) => network.chainId);
}

export function isSelectableEvmChainId(chainId: number): chainId is SelectableEvmChainId;
export function isSelectableEvmChainId(chainId: number, networks: SelectableNetwork[]): boolean;
export function isSelectableEvmChainId(chainId: number, networks: SelectableNetwork[] = SELECTABLE_NETWORKS): boolean {
  return getSelectableEvmChainIds(networks).includes(chainId);
}

export type { EvmChainDescriptor, SelectableEvmChainId } from './evm-chains';
