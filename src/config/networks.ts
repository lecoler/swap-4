export type NetworkKind = 'evm' | 'solana';

interface SelectableNetworkBase {
  key: string;
  name: string;
  iconSrc: string;
  networkKind: NetworkKind;
}

export interface SelectableEvmNetwork extends SelectableNetworkBase {
  networkKind: 'evm';
  chainId: number;
}

export interface SelectableSolanaNetwork extends SelectableNetworkBase {
  networkKind: 'solana';
}

export type SelectableNetwork = SelectableEvmNetwork | SelectableSolanaNetwork;

export const SOLANA_CHAIN_ICON_SRC = '/assets/chains/sol.svg';

export const SELECTABLE_NETWORKS: SelectableNetwork[] = [
  {
    networkKind: 'evm',
    key: 'bsc',
    name: 'BSC',
    chainId: 56,
    iconSrc: '/assets/chains/bnb.png',
  },
  {
    networkKind: 'evm',
    key: 'base',
    name: 'Base',
    chainId: 8453,
    iconSrc: '/assets/chains/base.png',
  },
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

export function isSelectableEvmChainId(chainId: number, networks: SelectableNetwork[] = SELECTABLE_NETWORKS): boolean {
  return getSelectableEvmChainIds(networks).includes(chainId);
}
