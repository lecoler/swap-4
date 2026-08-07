import { describe, expect, it, vi } from 'vitest';
import {
  readWalletChainId,
  readWalletNetworkName,
} from '../../src/ecosystems/evm/domains/wallet/wallet-network';
import type { Eip1193Provider } from '../../src/ecosystems/evm/domains/wallet/wallet-types';

describe('wallet network metadata', () => {
  it('reads a wallet-reported network name without treating chain ids as names', () => {
    const namedProvider = {
      chainName: '  Ethereum   Mainnet ',
      request: vi.fn(),
    } as unknown as Eip1193Provider;
    const numericProvider = {
      network: { name: '0x1' },
      request: vi.fn(),
    } as unknown as Eip1193Provider;

    expect(readWalletNetworkName(namedProvider)).toBe('Ethereum Mainnet');
    expect(readWalletNetworkName(numericProvider)).toBeUndefined();
  });

  it('falls back to a known network name resolved from chain id', () => {
    const provider = {
      request: vi.fn(),
    } as unknown as Eip1193Provider;

    expect(readWalletNetworkName(provider, 1)).toBe('Ethereum');
    expect(readWalletNetworkName(provider, 42161)).toBe('Arbitrum One');
    expect(readWalletNetworkName(provider, 860621)).toBe('PGP');
    expect(readWalletNetworkName(provider, 196)).toBe('X Layer');
    expect(readWalletNetworkName(provider, 4663)).toBe('Robinhood');
    expect(readWalletNetworkName(provider, 999999)).toBeUndefined();
  });

  it('prefers an exposed chain id and falls back to eth_chainId', async () => {
    const exposedProvider = {
      chainId: '0x2105',
      request: vi.fn(),
    } as Eip1193Provider;
    const requestedProvider = {
      request: vi.fn(async () => '0x1'),
    } as Eip1193Provider;

    await expect(readWalletChainId(exposedProvider)).resolves.toBe(8453);
    expect(exposedProvider.request).not.toHaveBeenCalled();
    await expect(readWalletChainId(requestedProvider)).resolves.toBe(1);
    expect(requestedProvider.request).toHaveBeenCalledWith({ method: 'eth_chainId' });
  });
});
