import {
  collectEvmProviderCandidates,
  isSolanaProvider,
  readInjectedNetworkHints,
  type Eip1193LiteProvider,
  type EvmProviderCandidate,
  type InjectedEvmNetwork,
  type InjectedNetworkProbeResult,
  type InjectedSolanaNetwork,
  type ProbeWindow,
  type SolanaLiteProvider,
} from './injected-network-hints';

export {
  readInjectedNetworkHints,
  type Eip1193LiteProvider,
  type InjectedEvmNetwork,
  type InjectedNetworkHints,
  type InjectedNetworkProbeResult,
  type InjectedSolanaNetwork,
} from './injected-network-hints';

const EVM_CHAIN_ID_TIMEOUT_MS = 180;

function parseChainId(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value !== 'string') return undefined;
  const parsed = Number.parseInt(value, value.startsWith('0x') ? 16 : 10);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function evmProviderLabel(provider: Eip1193LiteProvider, source: string): string {
  if (provider.isBinance || provider.isBinanceWallet || source === 'binancew3w') return 'Binance Web3 Wallet';
  if (provider.isOkxWallet || source === 'okxwallet') return 'OKX Wallet';
  if (provider.isTokenPocket || source === 'tokenpocket') return 'TokenPocket';
  if (provider.isMetaMask) return 'MetaMask';
  return 'Injected Wallet';
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, win: Window): Promise<T | undefined> {
  return new Promise((resolve) => {
    const timer = win.setTimeout(() => resolve(undefined), timeoutMs);
    void promise
      .then((value) => resolve(value))
      .catch(() => resolve(undefined))
      .finally(() => win.clearTimeout(timer));
  });
}

async function readEvmChainId(provider: Eip1193LiteProvider, win: Window): Promise<number | undefined> {
  const exposed = parseChainId(provider.chainId);
  if (exposed) return exposed;
  if (!provider.request) return undefined;
  try {
    const chainHex = await withTimeout(
      Promise.resolve(provider.request<string>({ method: 'eth_chainId' })),
      EVM_CHAIN_ID_TIMEOUT_MS,
      win,
    );
    return parseChainId(chainHex);
  } catch {
    return undefined;
  }
}

async function readEvmNetwork(
  candidates: readonly EvmProviderCandidate[],
  win: Window,
): Promise<InjectedEvmNetwork | undefined> {
  if (candidates.length === 0) return undefined;

  const exposedCandidate = candidates.find(({ provider }) => Boolean(parseChainId(provider.chainId)));
  if (exposedCandidate) {
    return {
      kind: 'evm',
      detected: true,
      chainId: parseChainId(exposedCandidate.provider.chainId),
      providerLabel: evmProviderLabel(exposedCandidate.provider, exposedCandidate.source),
      source: exposedCandidate.source,
    };
  }

  const chainIds = await Promise.all(candidates.map(({ provider }) => readEvmChainId(provider, win)));
  const readableIndex = chainIds.findIndex((chainId) => chainId !== undefined);
  const selectedIndex = readableIndex >= 0 ? readableIndex : 0;
  const selected = candidates[selectedIndex];
  return {
    kind: 'evm',
    detected: true,
    chainId: chainIds[selectedIndex],
    providerLabel: evmProviderLabel(selected.provider, selected.source),
    source: selected.source,
  };
}

function normalizedSolanaProviderName(provider: SolanaLiteProvider): string {
  return provider.name?.trim().toLowerCase() ?? '';
}

function solanaProviderIdFromName(provider: SolanaLiteProvider): string | undefined {
  const name = normalizedSolanaProviderName(provider);
  if (name === 'phantom') return 'phantom';
  if (name === 'backpack') return 'backpack';
  if (name === 'solflare') return 'solflare';
  if (name === 'tokenpocket' || name === 'tp wallet') return 'tokenpocket';
  if (name === 'trust wallet' || name === 'trust') return 'trust';
  if (name === 'coinbase wallet' || name === 'coinbase') return 'coinbase';
  if (name === 'bitget wallet' || name === 'bitkeep') return 'bitget';
  return undefined;
}

function isTokenPocketProvider(provider: SolanaLiteProvider): boolean {
  return provider.isTokenPocket || solanaProviderIdFromName(provider) === 'tokenpocket';
}

function isTokenPocketSolanaProvider(value: unknown): value is SolanaLiteProvider {
  return isSolanaProvider(value) && isTokenPocketProvider(value);
}

function solanaProviderLabel(provider: SolanaLiteProvider, fallbackLabel: string): string {
  const nameId = solanaProviderIdFromName(provider);
  if (nameId === 'phantom') return 'Phantom';
  if (nameId === 'backpack') return 'Backpack';
  if (nameId === 'solflare') return 'Solflare';
  if (nameId === 'tokenpocket') return 'TokenPocket';
  if (nameId === 'trust') return 'Trust Wallet';
  if (nameId === 'coinbase') return 'Coinbase Wallet';
  if (nameId === 'bitget') return 'Bitget';
  if (provider.isTokenPocket) return 'TokenPocket';
  if (provider.isPhantom) return 'Phantom';
  if (provider.isBackpack) return 'Backpack';
  if (provider.isSolflare) return 'Solflare';
  if (provider.isTrust) return 'Trust Wallet';
  if (provider.isBitKeep) return 'Bitget';
  return fallbackLabel;
}

function firstSolanaProvider(win: Partial<ProbeWindow>): InjectedSolanaNetwork | undefined {
  const windowSolanaId = win.solana && isSolanaProvider(win.solana) ? solanaProviderIdFromName(win.solana) : undefined;
  const candidates: Array<[string, unknown, string]> = [
    [windowSolanaId ? `${windowSolanaId}.solana` : 'wallet-standard.solana', windowSolanaId ? win.solana : undefined, solanaProviderLabel(win.solana ?? {}, 'Solana Wallet')],
    ['tokenpocket.solana', isTokenPocketSolanaProvider(win.solana) ? win.solana : undefined, 'TokenPocket'],
    ['phantom.solana', win.phantom?.solana, 'Phantom'],
    ['backpack', win.backpack, 'Backpack'],
    ['solflare', win.solflare, 'Solflare'],
    ['trustwallet.solana', win.trustwallet?.solana, 'Trust Wallet'],
    ['coinbaseSolana', win.coinbaseSolana, 'Coinbase Wallet'],
    ['bitkeep.solana', win.bitkeep?.solana, 'Bitget'],
    ['window.solana', win.solana, 'Solana Wallet'],
  ];
  for (const [source, provider, fallbackLabel] of candidates) {
    if (!isSolanaProvider(provider)) continue;
    return { kind: 'solana', detected: true, providerLabel: solanaProviderLabel(provider, fallbackLabel), source };
  }
  return undefined;
}

export async function probeInjectedNetworks(
  win: ProbeWindow = window as ProbeWindow,
  storage: Storage | undefined = typeof window !== 'undefined' ? window.localStorage : undefined,
  announcedProviders: readonly Eip1193LiteProvider[] = [],
): Promise<InjectedNetworkProbeResult> {
  const evm = await readEvmNetwork(collectEvmProviderCandidates(win, announcedProviders), win);
  const hints = readInjectedNetworkHints(win, storage, announcedProviders);
  return {
    evm,
    solana: firstSolanaProvider(win),
    storedKind: hints.storedKind,
    hasStoredEvmWallet: hints.hasStoredEvmWallet,
  };
}
