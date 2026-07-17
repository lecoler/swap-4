import { readStoredNetworkKind, type NetworkKind } from './network-kind-persistence';
import { readUserPreferences } from '../../shared/preferences/user-preferences';

type Eip1193LiteProvider = {
  request?: <T = unknown>(args: { method: string; params?: unknown[] | Record<string, unknown> }) => Promise<T>;
  chainId?: string | number;
  isMetaMask?: boolean;
  isTokenPocket?: boolean;
  isOkxWallet?: boolean;
  isBinance?: boolean;
  isBinanceWallet?: boolean;
};

type SolanaLiteProvider = {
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

interface ProbeWindow extends Window {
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

const EVM_CHAIN_ID_TIMEOUT_MS = 180;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object');
}

function hasRequest(value: unknown): value is Eip1193LiteProvider {
  return isRecord(value) && typeof value.request === 'function';
}

function unwrapEvmProvider(value: unknown): Eip1193LiteProvider | undefined {
  if (hasRequest(value)) return value;
  if (isRecord(value) && hasRequest(value.ethereum)) return value.ethereum;
  return undefined;
}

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

function firstEvmProvider(win: Partial<ProbeWindow>): { provider: Eip1193LiteProvider; source: string } | undefined {
  const candidates: Array<[string, unknown]> = [
    ['binancew3w', win.binancew3w],
    ['okxwallet', win.okxwallet],
    ['tokenpocket', win.tokenpocket],
    ['window.ethereum', win.ethereum],
  ];
  for (const [source, candidate] of candidates) {
    const provider = unwrapEvmProvider(candidate);
    if (provider) return { provider, source };
  }
  return undefined;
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
  const chainHex = await withTimeout(provider.request<string>({ method: 'eth_chainId' }), EVM_CHAIN_ID_TIMEOUT_MS, win);
  return parseChainId(chainHex);
}

function isSolanaProvider(value: unknown): value is SolanaLiteProvider {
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

export function readInjectedNetworkHints(
  win: ProbeWindow = window as ProbeWindow,
  storage: Storage | undefined = typeof window !== 'undefined' ? window.localStorage : undefined,
): InjectedNetworkHints {
  return {
    hasEvmProvider: Boolean(firstEvmProvider(win)),
    hasSolanaProvider: Boolean(firstSolanaProvider(win)),
    storedKind: readStoredNetworkKind(storage),
    hasStoredEvmWallet: Boolean(readUserPreferences(storage).walletHints.lastEvmWalletId),
  };
}

export async function probeInjectedNetworks(
  win: ProbeWindow = window as ProbeWindow,
  storage: Storage | undefined = typeof window !== 'undefined' ? window.localStorage : undefined,
): Promise<InjectedNetworkProbeResult> {
  const evmCandidate = firstEvmProvider(win);
  const evm = evmCandidate
    ? {
        kind: 'evm' as const,
        detected: true,
        chainId: await readEvmChainId(evmCandidate.provider, win),
        providerLabel: evmProviderLabel(evmCandidate.provider, evmCandidate.source),
        source: evmCandidate.source,
      }
    : undefined;

  const hints = readInjectedNetworkHints(win, storage);
  return {
    evm,
    solana: firstSolanaProvider(win),
    storedKind: hints.storedKind,
    hasStoredEvmWallet: hints.hasStoredEvmWallet,
  };
}
