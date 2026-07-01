import type { Eip6963ProviderDetail } from './eip6963';
import type { Eip1193Provider, WalletId, WalletProviderSource, WalletTarget } from './wallet-types';
import { logDevEvent } from '../../../../shared/debug/dev-event-log';

interface WalletWindow extends Window {
  ethereum?: Eip1193Provider;
  okxwallet?: Eip1193Provider;
  tokenpocket?: { ethereum?: Eip1193Provider } | Eip1193Provider;
  binancew3w?: { ethereum?: Eip1193Provider } | Eip1193Provider;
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
  if (provider.isOkxWallet) return 'okx';
  if (provider.isMetaMask) return 'metamask';
  return 'injected';
}

function walletIdFromEip6963(detail: Eip6963ProviderDetail): WalletId | undefined {
  const rdns = detail.info.rdns.toLowerCase();
  const name = detail.info.name.toLowerCase();
  if (rdns.includes('metamask') || name.includes('metamask')) return 'metamask';
  if (rdns.includes('tokenpocket') || name.includes('tokenpocket')) return 'tokenpocket';
  if (rdns.includes('binance') || name.includes('binance')) return 'binance';
  if (rdns.includes('okx') || name.includes('okx')) return 'okx';
  return undefined;
}

function targetFromProvider(
  provider: Eip1193Provider,
  forcedId?: WalletId,
  options: { source?: WalletProviderSource; rdns?: string; eip6963Name?: string } = {},
): WalletTarget {
  const id = forcedId ?? identifyWallet(provider);
  return {
    id,
    label: id === 'injected' && options.eip6963Name ? options.eip6963Name : LABELS[id],
    provider,
    injected: true,
    source: options.source,
    rdns: options.rdns,
    eip6963Name: options.eip6963Name,
    mobileExchangeApp: id === 'binance' || id === 'gate' || id === 'okx',
    extension: id === 'metamask' || id === 'okx' || id === 'tokenpocket',
  };
}

export function detectWalletProviders(
  win: Partial<WalletWindow> = window,
  eip6963Providers: Eip6963ProviderDetail[] = [],
): WalletTarget[] {
  const found: WalletTarget[] = [];
  const seen = new Set<Eip1193Provider>();
  const seenIds = new Set<WalletId>();

  const add = (
    provider: Eip1193Provider | null,
    forcedId?: WalletId,
    options: { source?: WalletProviderSource; rdns?: string; eip6963Name?: string } = {},
  ) => {
    if (!provider || seen.has(provider)) return;
    const id = forcedId ?? identifyWallet(provider);
    if (seenIds.has(id)) return;
    seen.add(provider);
    seenIds.add(id);
    found.push(targetFromProvider(provider, id, options));
  };

  add(unwrapProvider(win.tokenpocket), 'tokenpocket', { source: 'namespace' });
  add(unwrapProvider(win.okxwallet), 'okx', { source: 'namespace' });
  add(unwrapProvider(win.binancew3w), 'binance', { source: 'namespace' });

  for (const detail of eip6963Providers) {
    const id = walletIdFromEip6963(detail) ?? 'injected';
    add(detail.provider, id, {
      source: 'eip6963',
      rdns: detail.info.rdns,
      eip6963Name: detail.info.name,
    });
  }

  const ethereum = win.ethereum;
  add(ethereum ?? null, undefined, { source: 'window-ethereum' });

  if (__DEV_EVENT_LOG__) {
    logDevEvent('wallet', 'provider:detected', () => ({
      count: found.length,
      wallets: found.map((wallet) => ({
        id: wallet.id,
        label: wallet.label,
        source: wallet.source,
        rdns: wallet.rdns,
        eip6963Name: wallet.eip6963Name,
      })),
    }));
  }

  return found;
}
