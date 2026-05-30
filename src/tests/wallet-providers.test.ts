import { describe, expect, it } from 'vitest';
import { detectWalletProviders } from '../wallet/providers';
import type { Eip1193Provider } from '../wallet/wallet-types';

function provider(flags: Partial<Eip1193Provider> = {}): Eip1193Provider {
  return {
    request: async <T = unknown>() => '0x1' as T,
    ...flags,
  };
}

describe('wallet provider detection', () => {
  it('detects MetaMask from window.ethereum', () => {
    const [wallet] = detectWalletProviders({ ethereum: provider({ isMetaMask: true }) });

    expect(wallet.id).toBe('metamask');
  });

  it('detects TokenPocket from namespace', () => {
    const [wallet] = detectWalletProviders({ tokenpocket: { ethereum: provider() } });

    expect(wallet.id).toBe('tokenpocket');
  });

  it('detects OKX from namespace', () => {
    const [wallet] = detectWalletProviders({ okxwallet: provider() });

    expect(wallet.id).toBe('okx');
  });

  it('detects Binance from namespace', () => {
    const [wallet] = detectWalletProviders({ BinanceChain: provider() });

    expect(wallet.id).toBe('binance');
  });

  it('detects Gate from namespace', () => {
    const [wallet] = detectWalletProviders({ gatewallet: { ethereum: provider() } });

    expect(wallet.id).toBe('gate');
  });

  it('returns multiple providers for explicit selection', () => {
    const wallets = detectWalletProviders({
      ethereum: {
        request: async <T = unknown>() => '0x1' as T,
        providers: [provider({ isMetaMask: true }), provider({ isOkxWallet: true })],
      },
    });

    expect(wallets.map((wallet) => wallet.id)).toEqual(['metamask', 'okx', 'injected']);
  });
});
