import type { SolanaWalletProviderInfo } from './wallet';

const STORAGE_KEY = 'w:solana:last-wallet-id';

export function getStoredSolanaWalletId(storage: Pick<Storage, 'getItem'> = localStorage): SolanaWalletProviderInfo['id'] | undefined {
  const value = storage.getItem(STORAGE_KEY);
  return value === 'phantom' || value === 'backpack' || value === 'solflare' || value === 'injected' ? value : undefined;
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
