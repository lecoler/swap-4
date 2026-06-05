import type { Eip1193Provider, WalletId, WalletTarget } from './wallet-types';

interface WalletWindow extends Window {
  ethereum?: Eip1193Provider;
  okxwallet?: Eip1193Provider;
  tokenpocket?: { ethereum?: Eip1193Provider } | Eip1193Provider;
  BinanceChain?: Eip1193Provider;
  binancew3w?: { ethereum?: Eip1193Provider } | Eip1193Provider;
  gatewallet?: { ethereum?: Eip1193Provider } | Eip1193Provider;
}

const LABELS: Record<WalletId, string> = {
  metamask: 'MetaMask',
  tokenpocket: 'TokenPocket',
  okx: 'OKX Wallet',
  binance: 'Binance Web3 Wallet',
  gate: 'Gate Wallet',
  injected: 'Injected Wallet',
};

function hasRequest(provider: unknown): provider is Eip1193Provider {
  return Boolean(provider && typeof provider === 'object' && 'request' in provider);
}

function unwrapProvider(candidate: unknown): Eip1193Provider | null {
  if (hasRequest(candidate)) return candidate;
  if (candidate && typeof candidate === 'object' && 'ethereum' in candidate) {
    const ethereum = (candidate as { ethereum?: unknown }).ethereum;
    if (hasRequest(ethereum)) return ethereum;
  }
  return null;
}

function identifyWallet(provider: Eip1193Provider): WalletId {
  if (provider.isTokenPocket) return 'tokenpocket';
  if (provider.isOkxWallet || provider.isOKExWallet) return 'okx';
  if (provider.isBinance || provider.isBinanceWallet) return 'binance';
  if (provider.isGateWallet) return 'gate';
  if (provider.isMetaMask) return 'metamask';
  return 'injected';
}

function targetFromProvider(provider: Eip1193Provider, forcedId?: WalletId): WalletTarget {
  const id = forcedId ?? identifyWallet(provider);
  return {
    id,
    label: LABELS[id],
    provider,
    injected: true,
    mobileExchangeApp: id === 'binance' || id === 'gate' || id === 'okx',
    extension: id === 'metamask' || id === 'okx' || id === 'tokenpocket',
  };
}

export function detectWalletProviders(win: Partial<WalletWindow> = window): WalletTarget[] {
  const found: WalletTarget[] = [];
  const seen = new Set<Eip1193Provider>();
  const seenIds = new Set<WalletId>();

  const add = (provider: Eip1193Provider | null, forcedId?: WalletId) => {
    if (!provider || seen.has(provider)) return;
    const id = forcedId ?? identifyWallet(provider);
    if (seenIds.has(id)) return;
    seen.add(provider);
    seenIds.add(id);
    found.push(targetFromProvider(provider, id));
  };

  add(unwrapProvider(win.tokenpocket), 'tokenpocket');
  add(unwrapProvider(win.okxwallet), 'okx');
  add(unwrapProvider(win.BinanceChain), 'binance');
  add(unwrapProvider(win.binancew3w), 'binance');
  add(unwrapProvider(win.gatewallet), 'gate');
  const ethereum = win.ethereum;
  if (ethereum?.providers?.length) {
    for (const provider of ethereum.providers) add(provider);
  }
  add(ethereum ?? null);

  return found;
}
