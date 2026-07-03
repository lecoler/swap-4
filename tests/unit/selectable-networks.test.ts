import { describe, expect, it } from 'vitest';
import {
  getSelectableEvmChainIds,
  getSelectableNetworks,
  isSelectableEvmChainId,
  type SelectableNetwork,
} from '../../src/config/networks';

describe('selectable networks', () => {
  it('keeps BSC and Solana in one global network selection list', () => {
    expect(getSelectableNetworks()).toEqual([
      expect.objectContaining({
        networkKind: 'evm',
        key: 'bsc',
        name: 'BSC',
        chainId: 56,
        iconSrc: '/assets/chains/bnb.png',
      }),
      expect.objectContaining({
        networkKind: 'solana',
        key: 'solana',
        name: 'Solana',
        iconSrc: '/assets/chains/sol.svg',
      }),
    ]);
  });

  it('derives future EVM chain ids from the same list without defaulting to BSC', () => {
    const networks: SelectableNetwork[] = [
      { networkKind: 'evm', key: 'ethereum', name: 'ETH', chainId: 1, iconSrc: '/assets/chains/ethereum.png' },
      { networkKind: 'evm', key: 'bsc', name: 'BSC', chainId: 56, iconSrc: '/assets/chains/bnb.png' },
      { networkKind: 'solana', key: 'solana', name: 'Solana', iconSrc: '/assets/chains/sol.png' },
    ];

    expect(getSelectableEvmChainIds(networks)).toEqual([1, 56]);
    expect(isSelectableEvmChainId(1, networks)).toBe(true);
  });
});
