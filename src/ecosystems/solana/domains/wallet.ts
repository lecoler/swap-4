import { PublicKey, VersionedTransaction, type Commitment, type Transaction } from '@solana/web3.js';
import { isSolanaPublicKey } from './address';

export type SolanaTransactionForSigning = Transaction | VersionedTransaction;
type SolanaSignTransactionResult =
  | SolanaTransactionForSigning
  | Uint8Array
  | Array<{ signedTransaction?: unknown }>;
type SolanaSignAndSendTransactionResult =
  | string
  | { signature?: unknown }
  | Array<{ signature?: unknown }>;
type SolanaConnectResult =
  | { publicKey?: unknown; accounts?: Array<{ address?: unknown; publicKey?: unknown }> }
  | void;

export interface SolanaWalletProvider {
  isPhantom?: boolean;
  isBackpack?: boolean;
  isSolflare?: boolean;
  isTokenPocket?: boolean;
  isTrust?: boolean;
  isBitKeep?: boolean;
  isConnected?: boolean;
  name?: string;
  publicKey?: unknown;
  connect?: (options?: { onlyIfTrusted?: boolean }) => Promise<SolanaConnectResult>;
  disconnect?: () => Promise<void> | void;
  signAndSendTransaction?: (transaction: SolanaTransactionForSigning) => Promise<SolanaSignAndSendTransactionResult>;
  signTransaction?: (transaction: SolanaTransactionForSigning) => Promise<SolanaSignTransactionResult>;
  on?: (event: 'connect' | 'disconnect' | 'accountChanged', listener: (...args: unknown[]) => void) => void;
  removeListener?: (event: 'connect' | 'disconnect' | 'accountChanged', listener: (...args: unknown[]) => void) => void;
  off?: (event: 'connect' | 'disconnect' | 'accountChanged', listener: (...args: unknown[]) => void) => void;
}

export interface SolanaWalletProviderInfo {
  id: 'phantom' | 'backpack' | 'solflare' | 'tokenpocket' | 'trust' | 'coinbase' | 'bitget' | 'injected';
  label: string;
  source: string;
  provider: SolanaWalletProvider;
  priority: number;
}

export interface ConnectedSolanaWallet {
  address: string;
  publicKey: PublicKey;
  provider: SolanaWalletProvider;
  walletId: SolanaWalletProviderInfo['id'];
  providerLabel: string;
}

export interface ConfirmSolanaSignatureOptions {
  commitment?: Commitment;
  timeoutMs?: number;
  pollIntervalMs?: number;
}

export interface SolanaSignatureStatus {
  err?: unknown;
  confirmationStatus?: string | null;
}

export interface SolanaSignatureStatusConnection {
  getSignatureStatuses: (
    signatures: string[],
    config?: { searchTransactionHistory?: boolean },
  ) => Promise<{ value: Array<SolanaSignatureStatus | null> }>;
}

export interface SolanaSendTransactionConnection extends SolanaSignatureStatusConnection {
  sendRawTransaction: (rawTransaction: Uint8Array) => Promise<string>;
}

interface SolanaProviderWindow extends Window {
  solana?: SolanaWalletProvider;
  phantom?: { solana?: SolanaWalletProvider };
  backpack?: SolanaWalletProvider;
  solflare?: SolanaWalletProvider;
  trustwallet?: { solana?: SolanaWalletProvider };
  coinbaseSolana?: SolanaWalletProvider;
  bitkeep?: { solana?: SolanaWalletProvider };
}

const DEFAULT_CONFIRM_TIMEOUT_MS = 30_000;
const DEFAULT_CONFIRM_POLL_INTERVAL_MS = 1_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object');
}

function isSolanaWalletProvider(value: unknown): value is SolanaWalletProvider {
  return isRecord(value) && Boolean(
    value.isPhantom ||
      value.isBackpack ||
      value.isSolflare ||
      value.isTokenPocket ||
      value.isTrust ||
      value.isBitKeep ||
      value.publicKey ||
      typeof value.connect === 'function' ||
      typeof value.signTransaction === 'function' ||
      typeof value.signAndSendTransaction === 'function',
  );
}

function normalizedProviderName(provider: SolanaWalletProvider): string {
  return provider.name?.trim().toLowerCase() ?? '';
}

function providerIdFromName(provider: SolanaWalletProvider): SolanaWalletProviderInfo['id'] | undefined {
  const name = normalizedProviderName(provider);
  if (name === 'phantom') return 'phantom';
  if (name === 'backpack') return 'backpack';
  if (name === 'solflare') return 'solflare';
  if (name === 'tokenpocket' || name === 'tp wallet') return 'tokenpocket';
  if (name === 'trust wallet' || name === 'trust') return 'trust';
  if (name === 'coinbase wallet' || name === 'coinbase') return 'coinbase';
  if (name === 'bitget wallet' || name === 'bitkeep') return 'bitget';
  return undefined;
}

function isTokenPocketProvider(provider: SolanaWalletProvider): boolean {
  return provider.isTokenPocket || providerIdFromName(provider) === 'tokenpocket';
}

function isTokenPocketSolanaProvider(value: unknown): value is SolanaWalletProvider {
  return isSolanaWalletProvider(value) && isTokenPocketProvider(value);
}

function providerId(provider: SolanaWalletProvider, fallback: SolanaWalletProviderInfo['id']): SolanaWalletProviderInfo['id'] {
  const namedId = providerIdFromName(provider);
  if (namedId) return namedId;
  if (isTokenPocketProvider(provider)) return 'tokenpocket';
  if (provider.isPhantom) return 'phantom';
  if (provider.isBackpack) return 'backpack';
  if (provider.isSolflare) return 'solflare';
  if (provider.isTrust) return 'trust';
  if (provider.isBitKeep) return 'bitget';
  return fallback;
}

function providerLabel(id: SolanaWalletProviderInfo['id']): string {
  if (id === 'phantom') return 'Phantom';
  if (id === 'backpack') return 'Backpack';
  if (id === 'solflare') return 'Solflare';
  if (id === 'tokenpocket') return 'TokenPocket';
  if (id === 'trust') return 'Trust Wallet';
  if (id === 'coinbase') return 'Coinbase Wallet';
  if (id === 'bitget') return 'Bitget';
  return 'Solana Wallet';
}

function fallbackIdFromSource(source: string): SolanaWalletProviderInfo['id'] {
  if (source === 'phantom.solana' || source === 'wallet-standard:phantom') return 'phantom';
  if (source === 'backpack.solana' || source === 'backpack' || source === 'wallet-standard:backpack') return 'backpack';
  if (source === 'solflare.solana' || source === 'solflare' || source === 'wallet-standard:solflare') return 'solflare';
  if (source === 'tokenpocket.solana') return 'tokenpocket';
  if (source === 'trust.solana' || source === 'trustwallet.solana') return 'trust';
  if (source === 'coinbase.solana' || source === 'coinbaseSolana') return 'coinbase';
  if (source === 'bitget.solana' || source === 'bitkeep.solana') return 'bitget';
  return 'injected';
}

export function getSolanaProviderLabel(provider: SolanaWalletProvider, source = ''): string {
  return providerLabel(providerId(provider, fallbackIdFromSource(source)));
}

function providerPriority(id: SolanaWalletProviderInfo['id']): number {
  if (id === 'phantom') return 10;
  if (id === 'backpack') return 20;
  if (id === 'solflare') return 30;
  if (id === 'tokenpocket') return 40;
  if (id === 'trust') return 50;
  if (id === 'coinbase') return 60;
  if (id === 'bitget') return 70;
  return 100;
}

function publicKeyToString(publicKey: unknown): string | undefined {
  if (typeof publicKey === 'string') return publicKey;
  if (publicKey instanceof Uint8Array) return new PublicKey(publicKey).toBase58();
  if (isRecord(publicKey) && typeof publicKey.toBase58 === 'function') {
    const value = publicKey.toBase58();
    return typeof value === 'string' ? value : undefined;
  }
  if (isRecord(publicKey) && typeof publicKey.toBytes === 'function') {
    const value = publicKey.toBytes();
    if (value instanceof Uint8Array) return new PublicKey(value).toBase58();
  }
  return undefined;
}

function publicKeyFromConnectResult(response: SolanaConnectResult, provider: SolanaWalletProvider): unknown {
  if (isRecord(response)) {
    if (response.publicKey) return response.publicKey;
    if (Array.isArray(response.accounts)) {
      const account = response.accounts[0];
      if (account) return account.address ?? account.publicKey;
    }
  }
  return provider.publicKey;
}

export function detectSolanaProviders(win: Partial<SolanaProviderWindow> = window as SolanaProviderWindow): SolanaWalletProviderInfo[] {
  const windowSolanaId = win.solana && isSolanaWalletProvider(win.solana) ? providerIdFromName(win.solana) : undefined;
  const candidates: Array<[string, unknown, SolanaWalletProviderInfo['id']]> = [
    [
      windowSolanaId ? `${windowSolanaId}.solana` : 'wallet-standard.solana',
      windowSolanaId ? win.solana : undefined,
      windowSolanaId ?? 'injected',
    ],
    ['tokenpocket.solana', isTokenPocketSolanaProvider(win.solana) ? win.solana : undefined, 'tokenpocket'],
    ['phantom.solana', win.phantom?.solana, 'phantom'],
    ['backpack', win.backpack, 'backpack'],
    ['solflare', win.solflare, 'solflare'],
    ['trustwallet.solana', win.trustwallet?.solana, 'trust'],
    ['coinbaseSolana', win.coinbaseSolana, 'coinbase'],
    ['bitkeep.solana', win.bitkeep?.solana, 'bitget'],
    ['window.solana', win.solana, 'injected'],
  ];
  const seen = new Set<SolanaWalletProvider>();
  const providers: SolanaWalletProviderInfo[] = [];

  for (const [source, candidate, fallbackId] of candidates) {
    if (!isSolanaWalletProvider(candidate) || seen.has(candidate)) continue;
    seen.add(candidate);
    const id = providerId(candidate, fallbackId);
    providers.push({
      id,
      label: providerLabel(id),
      source,
      provider: candidate,
      priority: providerPriority(id),
    });
  }

  return providers.sort((a, b) => a.priority - b.priority);
}

export function selectPreferredSolanaProvider(providers: SolanaWalletProviderInfo[]): SolanaWalletProviderInfo | undefined {
  return [...providers].sort((a, b) => a.priority - b.priority)[0];
}

export function getInjectedSolanaProvider(win: Partial<SolanaProviderWindow> = window as SolanaProviderWindow): SolanaWalletProvider | undefined {
  return selectPreferredSolanaProvider(detectSolanaProviders(win))?.provider;
}

function connectedWalletFromPublicKey(
  provider: SolanaWalletProvider,
  walletId: SolanaWalletProviderInfo['id'],
  providerLabelText: string,
  publicKey: unknown,
): ConnectedSolanaWallet | undefined {
  const address = publicKeyToString(publicKey);
  if (!address || !isSolanaPublicKey(address)) return undefined;
  return {
    address,
    publicKey: new PublicKey(address),
    provider,
    walletId,
    providerLabel: providerLabelText,
  };
}

export async function connectSolanaWallet(
  providerInfoOrProvider: SolanaWalletProviderInfo | SolanaWalletProvider,
): Promise<ConnectedSolanaWallet> {
  const provider = 'provider' in providerInfoOrProvider ? providerInfoOrProvider.provider : providerInfoOrProvider;
  const walletId = 'id' in providerInfoOrProvider ? providerInfoOrProvider.id : providerId(provider, 'injected');
  const providerLabelText = 'label' in providerInfoOrProvider ? providerInfoOrProvider.label : providerLabel(providerId(provider, 'injected'));
  const response = await provider.connect?.();
  const connected = connectedWalletFromPublicKey(provider, walletId, providerLabelText, publicKeyFromConnectResult(response, provider));
  if (!connected) {
    throw new Error('Solana wallet did not return a valid public key');
  }
  return connected;
}

export async function restoreSolanaWallet(providerInfo: SolanaWalletProviderInfo): Promise<ConnectedSolanaWallet | undefined> {
  const current = connectedWalletFromPublicKey(providerInfo.provider, providerInfo.id, providerInfo.label, providerInfo.provider.publicKey);
  if (current && providerInfo.provider.isConnected !== false) return current;
  try {
    const response = await providerInfo.provider.connect?.({ onlyIfTrusted: true });
    return connectedWalletFromPublicKey(
      providerInfo.provider,
      providerInfo.id,
      providerInfo.label,
      publicKeyFromConnectResult(response, providerInfo.provider),
    );
  } catch {
    return undefined;
  }
}

export async function disconnectSolanaWallet(provider: SolanaWalletProvider): Promise<void> {
  await provider.disconnect?.();
}

export function normalizeSolanaSignature(value: unknown): string {
  if (Array.isArray(value)) return normalizeSolanaSignature(value[0]);
  if (typeof value === 'string' && value.length > 0) return value;
  if (value instanceof Uint8Array && value.length > 0) return encodeBase58(value);
  if (isRecord(value) && typeof value.signature === 'string' && value.signature.length > 0) return value.signature;
  if (isRecord(value) && value.signature instanceof Uint8Array && value.signature.length > 0) return encodeBase58(value.signature);
  throw new Error('Solana wallet did not return a valid transaction signature');
}

const BASE58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

function encodeBase58(bytes: Uint8Array): string {
  let value = 0n;
  for (const byte of bytes) {
    value = (value << 8n) + BigInt(byte);
  }
  let encoded = '';
  while (value > 0n) {
    const remainder = Number(value % 58n);
    encoded = BASE58_ALPHABET[remainder] + encoded;
    value /= 58n;
  }
  for (const byte of bytes) {
    if (byte !== 0) break;
    encoded = `1${encoded}`;
  }
  return encoded;
}

function commitmentSatisfied(current: string | null | undefined, expected: Commitment): boolean {
  if (expected === 'processed') return Boolean(current);
  if (expected === 'confirmed') return current === 'confirmed' || current === 'finalized';
  if (expected === 'finalized') return current === 'finalized';
  return current === 'confirmed' || current === 'finalized';
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function createUserRejectedSigningError(): Error & { code: number } {
  const error = new Error('User rejected the request.') as Error & { code: number };
  error.code = 4001;
  return error;
}

function assertSignedTransaction(value: unknown): SolanaTransactionForSigning {
  if (value && typeof value === 'object' && typeof (value as { serialize?: unknown }).serialize === 'function') {
    return value as SolanaTransactionForSigning;
  }
  throw createUserRejectedSigningError();
}

function signedTransactionBytes(value: unknown): Uint8Array | undefined {
  if (value instanceof Uint8Array) return value;
  if (Array.isArray(value)) return signedTransactionBytes(value[0]);
  if (isRecord(value) && value.signedTransaction instanceof Uint8Array) return value.signedTransaction;
  return undefined;
}

export async function confirmSolanaSignature(
  connection: SolanaSignatureStatusConnection,
  signature: string,
  options: ConfirmSolanaSignatureOptions = {},
): Promise<void> {
  const commitment = options.commitment ?? 'confirmed';
  const timeoutMs = options.timeoutMs ?? DEFAULT_CONFIRM_TIMEOUT_MS;
  const pollIntervalMs = options.pollIntervalMs ?? DEFAULT_CONFIRM_POLL_INTERVAL_MS;
  const start = Date.now();

  while (Date.now() - start <= timeoutMs) {
    const statuses = await connection.getSignatureStatuses([signature], { searchTransactionHistory: true });
    const status = statuses.value[0];
    if (status?.err) {
      throw new Error(`Solana transaction failed: ${JSON.stringify(status.err)}`);
    }
    if (status && commitmentSatisfied(status.confirmationStatus, commitment)) {
      return;
    }
    if (pollIntervalMs <= 0) break;
    await delay(pollIntervalMs);
  }

  throw new Error(`Timed out confirming Solana transaction: ${signature}`);
}

export async function sendSolanaTransaction(
  provider: SolanaWalletProvider,
  transaction: SolanaTransactionForSigning,
  connection: SolanaSendTransactionConnection,
  options: ConfirmSolanaSignatureOptions & { onSubmitted?: (signature: string) => void } = {},
): Promise<string> {
  let signature: string;

  if (transaction instanceof VersionedTransaction && provider.signTransaction) {
    const signed = await provider.signTransaction(transaction);
    signature = await connection.sendRawTransaction(signedTransactionBytes(signed) ?? assertSignedTransaction(signed).serialize());
  } else if (provider.signAndSendTransaction) {
    const result = await provider.signAndSendTransaction(transaction);
    if (!result) throw createUserRejectedSigningError();
    signature = normalizeSolanaSignature(result);
  } else if (provider.signTransaction) {
    const signed = await provider.signTransaction(transaction);
    signature = await connection.sendRawTransaction(signedTransactionBytes(signed) ?? assertSignedTransaction(signed).serialize());
  } else {
    throw new Error('Solana wallet does not support transaction signing');
  }

  options.onSubmitted?.(signature);
  await confirmSolanaSignature(connection, signature, options);
  return signature;
}
