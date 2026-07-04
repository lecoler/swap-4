import { statSync } from 'node:fs';
import { resolve } from 'node:path';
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
        iconSrc: '/assets/chains/solscan-logo.png',
      }),
    ]);
  });

  it('derives future EVM chain ids from the same list without defaulting to BSC', () => {
    const networks: SelectableNetwork[] = [
      { networkKind: 'evm', key: 'ethereum', name: 'ETH', chainId: 1, iconSrc: '/assets/chains/ethereum.png' },
      { networkKind: 'evm', key: 'bsc', name: 'BSC', chainId: 56, iconSrc: '/assets/chains/bnb.png' },
      { networkKind: 'solana', key: 'solana', name: 'Solana', iconSrc: '/assets/chains/solscan-logo.png' },
    ];

    expect(getSelectableEvmChainIds(networks)).toEqual([1, 56]);
    expect(isSelectableEvmChainId(1, networks)).toBe(true);
  });

  it('keeps the Solana chain icon as a small local asset', () => {
    const solana = getSelectableNetworks().find((network) => network.networkKind === 'solana');
    expect(solana?.iconSrc).toBe('/assets/chains/solscan-logo.png');

    const iconPath = resolve(process.cwd(), `public${solana?.iconSrc}`);
    expect(statSync(iconPath).size).toBeLessThanOrEqual(8_000);
  });
});
