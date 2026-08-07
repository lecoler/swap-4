export interface EvmChainDescriptor {
  readonly chainId: number;
  readonly key: string;
  readonly name: string;
  readonly iconSrc: string;
}

export const EVM_CHAIN_DESCRIPTORS = [
  {
    chainId: 56,
    key: 'bsc',
    name: 'BSC',
    iconSrc: '/assets/shared/bnb.png',
  },
  {
    chainId: 8453,
    key: 'base',
    name: 'Base',
    iconSrc: '/assets/chains/base.webp',
  },
  {
    chainId: 1,
    key: 'ethereum',
    name: 'Ethereum',
    iconSrc: '/assets/shared/ethereum.png',
  },
  {
    chainId: 42161,
    key: 'arbitrum',
    name: 'Arbitrum One',
    iconSrc: '/assets/chains/arbitrum.svg',
  },
  {
    chainId: 860621,
    key: 'pgp',
    name: 'PGP',
    iconSrc: '/assets/chains/pga.webp',
  },
  {
    chainId: 196,
    key: 'xlayer',
    name: 'X Layer',
    iconSrc: '/assets/chains/xlayer.webp',
  },
  {
    chainId: 4663,
    key: 'robinhood',
    name: 'Robinhood',
    iconSrc: '/assets/chains/robinhood.webp',
  },
] as const satisfies readonly EvmChainDescriptor[];

export type SelectableEvmChainDescriptor = (typeof EVM_CHAIN_DESCRIPTORS)[number];
export type SelectableEvmChainId = (typeof EVM_CHAIN_DESCRIPTORS)[number]['chainId'];

export function getEvmChainDescriptor<TChainId extends SelectableEvmChainId>(
  chainId: TChainId,
): Extract<SelectableEvmChainDescriptor, { chainId: TChainId }> {
  const descriptor = EVM_CHAIN_DESCRIPTORS.find((candidate) => candidate.chainId === chainId);
  if (!descriptor) throw new Error(`Missing EVM chain descriptor for chain ${chainId}`);
  return descriptor as Extract<SelectableEvmChainDescriptor, { chainId: TChainId }>;
}
