import { statSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EVM_CHAIN_DESCRIPTORS } from '../../src/config/evm-chains';
import {
  getSelectableEvmChainIds,
  getSelectableNetworks,
  isSelectableEvmChainId,
  type SelectableNetwork,
} from '../../src/config/networks';

describe('selectable networks', () => {
  it('keeps every production EVM chain and Solana in one global network selection list', () => {
    expect(getSelectableNetworks()).toEqual([
      expect.objectContaining({
        networkKind: 'evm',
        key: 'bsc',
        name: 'BSC',
        chainId: 56,
        iconSrc: '/assets/shared/bnb.png',
      }),
      expect.objectContaining({
        networkKind: 'evm',
        key: 'base',
        name: 'Base',
        chainId: 8453,
        iconSrc: '/assets/chains/base.webp',
      }),
      expect.objectContaining({
        networkKind: 'evm',
        key: 'ethereum',
        name: 'Ethereum',
        chainId: 1,
        iconSrc: '/assets/shared/ethereum.png',
      }),
      expect.objectContaining({
        networkKind: 'evm',
        key: 'arbitrum',
        name: 'Arbitrum One',
        chainId: 42161,
        iconSrc: '/assets/chains/arbitrum.svg',
      }),
      expect.objectContaining({
        networkKind: 'evm',
        key: 'pgp',
        name: 'PGP',
        chainId: 860621,
        iconSrc: '/assets/chains/pga.webp',
      }),
      expect.objectContaining({
        networkKind: 'evm',
        key: 'xlayer',
        name: 'X Layer',
        chainId: 196,
        iconSrc: '/assets/chains/xlayer.webp',
      }),
      expect.objectContaining({
        networkKind: 'evm',
        key: 'robinhood',
        name: 'Robinhood',
        chainId: 4663,
        iconSrc: '/assets/chains/robinhood.webp',
      }),
      expect.objectContaining({
        networkKind: 'solana',
        key: 'solana',
        name: 'Solana',
        iconSrc: '/assets/chains/sol.svg',
      }),
    ]);
  });

  it('derives EVM chain ids from a provided network list', () => {
    const networks: SelectableNetwork[] = [
      { networkKind: 'evm', key: 'testnet', name: 'Testnet', chainId: 97, iconSrc: '/assets/fallback/chain.svg' },
      { networkKind: 'evm', key: 'bsc', name: 'BSC', chainId: 56, iconSrc: '/assets/shared/bnb.png' },
      { networkKind: 'solana', key: 'solana', name: 'Solana', iconSrc: '/assets/chains/sol.svg' },
    ];

    expect(getSelectableEvmChainIds(networks)).toEqual([97, 56]);
    expect(isSelectableEvmChainId(97, networks)).toBe(true);
  });

  it('uses unique chain ids from the shared static EVM descriptors', () => {
    const chainIds = EVM_CHAIN_DESCRIPTORS.map((descriptor) => descriptor.chainId);
    expect(chainIds).toEqual([56, 8453, 1, 42161, 860621, 196, 4663]);
    expect(new Set(chainIds).size).toBe(chainIds.length);
    expect(getSelectableEvmChainIds()).toEqual(chainIds);
  });

  it('keeps the Solana chain icon as a small local asset', () => {
    const solana = getSelectableNetworks().find((network) => network.networkKind === 'solana');
    expect(solana?.iconSrc).toBe('/assets/chains/sol.svg');

    const iconPath = resolve(process.cwd(), `public${solana?.iconSrc}`);
    expect(statSync(iconPath).size).toBeLessThanOrEqual(8_000);
  });
});
