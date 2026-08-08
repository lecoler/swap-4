import { readUserPreferences } from '../../shared/preferences/user-preferences';
import { readStoredNetworkKind, type NetworkKind } from './network-kind-persistence';

export type Eip1193LiteProvider = {
  request?: <T = unknown>(args: { method: string; params?: unknown[] | Record<string, unknown> }) => Promise<T>;
  chainId?: string | number;
  isMetaMask?: boolean;
  isTokenPocket?: boolean;
  isOkxWallet?: boolean;
  isBinance?: boolean;
  isBinanceWallet?: boolean;
};

export type SolanaLiteProvider = {
  isPhantom?: boolean;
  isSolflare?: boolean;
  isBackpack?: boolean;
  isTokenPocket?: boolean;
  isTrust?: boolean;
  isBitKeep?: boolean;
  name?: string;
  publicKey?: unknown;
  connect?: unknown;
};

export interface ProbeWindow extends Window {
  ethereum?: Eip1193LiteProvider;
  okxwallet?: Eip1193LiteProvider;
  tokenpocket?: { ethereum?: Eip1193LiteProvider } | Eip1193LiteProvider;
  binancew3w?: { ethereum?: Eip1193LiteProvider } | Eip1193LiteProvider;
  solana?: SolanaLiteProvider;
  phantom?: { solana?: SolanaLiteProvider };
  backpack?: SolanaLiteProvider;
  solflare?: SolanaLiteProvider;
  trustwallet?: { solana?: SolanaLiteProvider };
  coinbaseSolana?: SolanaLiteProvider;
  bitkeep?: { solana?: SolanaLiteProvider };
}

export interface InjectedEvmNetwork {
  kind: 'evm';
  detected: boolean;
  chainId?: number;
  providerLabel?: string;
  source?: string;
}

export interface InjectedSolanaNetwork {
  kind: 'solana';
  detected: boolean;
  providerLabel?: string;
  source?: string;
}

export interface InjectedNetworkProbeResult {
  evm?: InjectedEvmNetwork;
  solana?: InjectedSolanaNetwork;
  storedKind?: NetworkKind;
  hasStoredEvmWallet: boolean;
}

export interface InjectedNetworkHints {
  hasEvmProvider: boolean;
  hasSolanaProvider: boolean;
  storedKind?: NetworkKind;
  hasStoredEvmWallet: boolean;
}

export interface EvmProviderCandidate {
  provider: Eip1193LiteProvider;
  source: string;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object');
}

export function hasEvmRequest(value: unknown): value is Eip1193LiteProvider {
  return isRecord(value) && typeof value.request === 'function';
}

function unwrapEvmProvider(value: unknown): Eip1193LiteProvider | undefined {
  if (hasEvmRequest(value)) return value;
  if (isRecord(value) && hasEvmRequest(value.ethereum)) return value.ethereum;
  return undefined;
}

export function collectEvmProviderCandidates(
  win: Partial<ProbeWindow>,
  announcedProviders: readonly Eip1193LiteProvider[] = [],
): EvmProviderCandidate[] {
  const candidates: Array<[string, unknown]> = [
    ['binancew3w', win.binancew3w],
    ['okxwallet', win.okxwallet],
    ['tokenpocket', win.tokenpocket],
    ['window.ethereum', win.ethereum],
    ...announcedProviders.map((provider, index): [string, unknown] => [
      index === 0 ? 'eip6963' : `eip6963.${index + 1}`,
      provider,
    ]),
  ];
  const detected: EvmProviderCandidate[] = [];
  const seen = new Set<Eip1193LiteProvider>();
  for (const [source, candidate] of candidates) {
    const provider = unwrapEvmProvider(candidate);
    if (!provider || seen.has(provider)) continue;
    seen.add(provider);
    detected.push({ provider, source });
  }
  return detected;
}

export function isSolanaProvider(value: unknown): value is SolanaLiteProvider {
  if (!isRecord(value)) return false;
  return Boolean(
    value.isPhantom ||
      value.isSolflare ||
      value.isBackpack ||
      value.isTokenPocket ||
      value.isTrust ||
      value.isBitKeep ||
      value.publicKey ||
      value.connect,
  );
}

function hasSolanaProvider(win: Partial<ProbeWindow>): boolean {
  return [
    win.solana,
    win.phantom?.solana,
    win.backpack,
    win.solflare,
    win.trustwallet?.solana,
    win.coinbaseSolana,
    win.bitkeep?.solana,
  ].some(isSolanaProvider);
}

export function readInjectedNetworkHints(
  win: ProbeWindow = window as ProbeWindow,
  storage: Storage | undefined = typeof window !== 'undefined' ? window.localStorage : undefined,
  announcedProviders: readonly Eip1193LiteProvider[] = [],
): InjectedNetworkHints {
  return {
    hasEvmProvider: collectEvmProviderCandidates(win, announcedProviders).length > 0,
    hasSolanaProvider: hasSolanaProvider(win),
    storedKind: readStoredNetworkKind(storage),
    hasStoredEvmWallet: Boolean(readUserPreferences(storage).walletHints.lastEvmWalletId),
  };
}
