import { describe, expect, it } from 'vitest';
import { detectWalletProviders } from '../../src/ecosystems/evm/domains/wallet/providers';
import type { Eip1193Provider } from '../../src/ecosystems/evm/domains/wallet/wallet-types';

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

  it('prefers TokenPocket when the provider also exposes MetaMask flag', () => {
    const [wallet] = detectWalletProviders({
      ethereum: provider({ isMetaMask: true, isTokenPocket: true }),
    });

    expect(wallet.id).toBe('tokenpocket');
  });

  it('ignores ethereum.providers and keeps the explicit TokenPocket identity', () => {
    const tokenPocketProvider = provider({ isMetaMask: true, isTokenPocket: true });
    const wallets = detectWalletProviders({
      tokenpocket: { ethereum: tokenPocketProvider },
      ethereum: {
        request: async <T = unknown>() => '0x1' as T,
        providers: [tokenPocketProvider, provider({ isMetaMask: true })],
      } as never,
    });

    expect(wallets.map((wallet) => wallet.id)).toEqual(['tokenpocket', 'injected']);
  });

  it('deduplicates TokenPocket when namespace and window.ethereum expose different provider objects', () => {
    const wallets = detectWalletProviders({
      tokenpocket: { ethereum: provider({ isMetaMask: true, isTokenPocket: true }) },
      ethereum: provider({ isMetaMask: true, isTokenPocket: true }),
    });

    expect(wallets.map((wallet) => wallet.id)).toEqual(['tokenpocket']);
  });

  it('detects OKX from namespace', () => {
    const [wallet] = detectWalletProviders({ okxwallet: provider() });

    expect(wallet.id).toBe('okx');
  });

  it('uses binancew3w.ethereum as the Binance DApp browser provider', () => {
    const binancew3wProvider = provider({ isBinanceWallet: true });

    const [wallet] = detectWalletProviders({ binancew3w: { ethereum: binancew3wProvider } });

    expect(wallet.id).toBe('binance');
    expect(wallet.label).toBe('Binance Web3 Wallet');
    expect(wallet.provider).toBe(binancew3wProvider);
    expect(wallet.source).toBe('namespace');
  });

  it('does not register legacy BinanceChain without the documented binancew3w provider', () => {
    const wallets = detectWalletProviders({ BinanceChain: provider({ isBinance: true }) } as never);

    expect(wallets.some((item) => item.id === 'binance')).toBe(false);
  });

  it('does not classify generic ethereum providers as Binance without binancew3w', () => {
    const wallets = detectWalletProviders({
      ethereum: provider({ isBinanceWallet: true }),
    });

    expect(wallets.some((wallet) => wallet.id === 'binance')).toBe(false);
  });

  it('does not register undocumented Gate namespace as a dedicated wallet', () => {
    const wallets = detectWalletProviders({ gatewallet: { ethereum: provider({ isGateWallet: true }) } } as never);

    expect(wallets.some((wallet) => wallet.id === 'gate')).toBe(false);
  });

  it('uses EIP-6963 providers for explicit selection', () => {
    const metamaskProvider = provider({ isMetaMask: true });
    const okxProvider = provider({ isOkxWallet: true });
    const wallets = detectWalletProviders({
      ethereum: provider(),
    }, [
      {
        info: { uuid: '1', name: 'MetaMask', icon: '', rdns: 'io.metamask' },
        provider: metamaskProvider,
      },
      {
        info: { uuid: '2', name: 'OKX Wallet', icon: '', rdns: 'com.okx.wallet' },
        provider: okxProvider,
      },
    ]);

    expect(wallets.map((wallet) => wallet.id)).toEqual(['metamask', 'okx', 'injected']);
  });
});
