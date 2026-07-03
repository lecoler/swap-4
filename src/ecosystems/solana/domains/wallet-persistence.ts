import type { SolanaWalletProviderInfo } from './wallet';

const STORAGE_KEY = 'w:solana:last-wallet-id';

const SUPPORTED_SOLANA_WALLET_IDS = new Set<SolanaWalletProviderInfo['id']>([
  'phantom',
  'backpack',
  'solflare',
  'tokenpocket',
  'trust',
  'coinbase',
  'bitget',
  'injected',
]);

export function getStoredSolanaWalletId(storage: Pick<Storage, 'getItem'> = localStorage): SolanaWalletProviderInfo['id'] | undefined {
  const value = storage.getItem(STORAGE_KEY);
  return SUPPORTED_SOLANA_WALLET_IDS.has(value as SolanaWalletProviderInfo['id'])
    ? value as SolanaWalletProviderInfo['id']
    : undefined;
}

export function storeSolanaWalletId(
  walletId: SolanaWalletProviderInfo['id'],
  storage: Pick<Storage, 'setItem'> = localStorage,
): void {
  storage.setItem(STORAGE_KEY, walletId);
}

export function clearStoredSolanaWalletId(storage: Pick<Storage, 'removeItem'> = localStorage): void {
  storage.removeItem(STORAGE_KEY);
}
