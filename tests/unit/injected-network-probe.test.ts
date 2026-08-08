import { describe, expect, it, vi } from 'vitest';
import {
  probeInjectedNetworks,
  readInjectedNetworkHints,
  type Eip1193LiteProvider,
} from '../../src/app/network/injected-network-probe';
import { observeInjectedProviders } from '../../src/app/network/injected-network-monitor';
import { updateUserPreferences } from '../../src/shared/preferences/user-preferences';

function storage(): Storage {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
    clear: () => values.clear(),
    key: (index: number) => Array.from(values.keys())[index] ?? null,
    get length() {
      return values.size;
    },
  } as Storage;
}

describe('injected network probe', () => {
  it('reads synchronous preload hints without requesting accounts or chain data', () => {
    const request = () => {
      throw new Error('Provider request must not run while reading hints.');
    };
    const targetStorage = storage();
    updateUserPreferences((preferences) => {
      preferences.navigation.networkKind = 'evm';
      preferences.walletHints.lastEvmWalletId = 'metamask';
    }, targetStorage);

    const hints = readInjectedNetworkHints({
      ethereum: { request },
      solana: { name: 'Phantom', connect: () => undefined },
    } as unknown as Window, targetStorage);

    expect(hints).toEqual({
      hasEvmProvider: true,
      hasSolanaProvider: true,
      storedKind: 'evm',
      hasStoredEvmWallet: true,
    });
  });

  it('uses a readable provider when an earlier injected namespace is not ready', async () => {
    const placeholderRequest = vi.fn(() => new Promise<never>(() => undefined));
    const readyRequest = vi.fn(async () => '0x2105');
    const result = await probeInjectedNetworks({
      setTimeout,
      clearTimeout,
      binancew3w: { ethereum: { request: placeholderRequest } },
      ethereum: { chainId: '0x2105', request: readyRequest },
    } as unknown as Window, storage());

    expect(result.evm).toMatchObject({
      detected: true,
      chainId: 8453,
      source: 'window.ethereum',
    });
    expect(placeholderRequest).not.toHaveBeenCalled();
    expect(readyRequest).not.toHaveBeenCalled();
  });

  it('falls back when an earlier provider throws while reading its chain', async () => {
    const result = await probeInjectedNetworks({
      setTimeout,
      clearTimeout,
      binancew3w: { ethereum: { request: () => { throw new Error('not ready'); } } },
      ethereum: { request: async () => '0x38' },
    } as unknown as Window, storage());

    expect(result.evm).toMatchObject({
      detected: true,
      chainId: 56,
      source: 'window.ethereum',
    });
  });

  it('discovers an EIP-6963-only provider and never requests accounts', async () => {
    const request = vi.fn(async ({ method }: { method: string }) => {
      if (method === 'eth_chainId') return '0x38';
      throw new Error(`Unexpected wallet request: ${method}`);
    }) as Eip1193LiteProvider['request'];
    const provider: Eip1193LiteProvider = { request };
    const onRequest = () => {
      window.dispatchEvent(new CustomEvent('eip6963:announceProvider', {
        detail: {
          info: { uuid: 'test', name: 'Test Wallet', icon: '', rdns: 'test.wallet' },
          provider,
        },
      }));
    };
    window.addEventListener('eip6963:requestProvider', onRequest);
    const observer = observeInjectedProviders(window, vi.fn());

    try {
      observer.requestEvmProviders();
      const result = await probeInjectedNetworks(
        { setTimeout, clearTimeout } as unknown as Window,
        storage(),
        observer.getEvmProviders(),
      );

      expect(result.evm).toMatchObject({
        detected: true,
        chainId: 56,
        source: 'eip6963',
      });
      expect(request).toHaveBeenCalledWith({ method: 'eth_chainId' });
      expect(request).not.toHaveBeenCalledWith({ method: 'eth_accounts' });
      expect(request).not.toHaveBeenCalledWith({ method: 'eth_requestAccounts' });
    } finally {
      observer.dispose();
      window.removeEventListener('eip6963:requestProvider', onRequest);
    }
  });

  it('detects Solana wallets from 3.0 provider namespaces without connecting', async () => {
    const connectCalls: string[] = [];
    const win = {
      setTimeout,
      clearTimeout,
      trustwallet: { solana: { isTrust: true, connect: () => connectCalls.push('trust') } },
      coinbaseSolana: { publicKey: { toBase58: () => '11111111111111111111111111111111' } },
      bitkeep: { solana: { isBitKeep: true } },
    } as unknown as Window;

    const result = await probeInjectedNetworks(win, storage());

    expect(result.solana).toMatchObject({
      kind: 'solana',
      detected: true,
      providerLabel: 'Trust Wallet',
      source: 'trustwallet.solana',
    });
    expect(connectCalls).toEqual([]);
  });

  it('detects Coinbase and Bitget when they are the first Solana providers', async () => {
    const coinbase = await probeInjectedNetworks({
      setTimeout,
      clearTimeout,
      coinbaseSolana: { publicKey: { toBase58: () => '11111111111111111111111111111111' } },
    } as unknown as Window, storage());

    expect(coinbase.solana?.providerLabel).toBe('Coinbase Wallet');
    expect(coinbase.solana?.source).toBe('coinbaseSolana');

    const bitget = await probeInjectedNetworks({
      setTimeout,
      clearTimeout,
      bitkeep: { solana: { isBitKeep: true } },
    } as unknown as Window, storage());

    expect(bitget.solana?.providerLabel).toBe('Bitget');
    expect(bitget.solana?.source).toBe('bitkeep.solana');
  });

  it('detects TokenPocket before its Phantom-compatible Solana provider', async () => {
    const provider = { isTokenPocket: true, isPhantom: true };
    const result = await probeInjectedNetworks({
      setTimeout,
      clearTimeout,
      solana: provider,
      phantom: { solana: provider },
    } as unknown as Window, storage());

    expect(result.solana).toMatchObject({
      kind: 'solana',
      detected: true,
      providerLabel: 'TokenPocket',
      source: 'tokenpocket.solana',
    });
  });

  it('detects TokenPocket from the official wallet-standard name', async () => {
    const provider = { name: 'TokenPocket', isPhantom: true, connect: () => undefined };
    const result = await probeInjectedNetworks({
      setTimeout,
      clearTimeout,
      solana: provider,
      phantom: { solana: provider },
    } as unknown as Window, storage());

    expect(result.solana).toMatchObject({
      kind: 'solana',
      detected: true,
      providerLabel: 'TokenPocket',
      source: 'tokenpocket.solana',
    });
  });

  it('detects supported Solana wallets from wallet-standard names', async () => {
    const wallets = [
      ['Phantom', 'Phantom', 'phantom.solana'],
      ['Backpack', 'Backpack', 'backpack.solana'],
      ['Solflare', 'Solflare', 'solflare.solana'],
      ['Trust Wallet', 'Trust Wallet', 'trust.solana'],
      ['Coinbase Wallet', 'Coinbase Wallet', 'coinbase.solana'],
      ['Bitget Wallet', 'Bitget', 'bitget.solana'],
    ] as const;

    for (const [name, providerLabel, source] of wallets) {
      const result = await probeInjectedNetworks({
        setTimeout,
        clearTimeout,
        solana: { name, connect: () => undefined },
      } as unknown as Window, storage());

      expect(result.solana).toMatchObject({
        kind: 'solana',
        detected: true,
        providerLabel,
        source,
      });
    }
  });
});
