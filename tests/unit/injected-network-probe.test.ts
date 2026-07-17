import { describe, expect, it } from 'vitest';
import { probeInjectedNetworks, readInjectedNetworkHints } from '../../src/app/network/injected-network-probe';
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
