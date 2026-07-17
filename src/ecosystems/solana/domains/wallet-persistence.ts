import type { SolanaWalletProviderInfo } from './wallet';
import { readUserPreferences, setUserPreference } from '../../../shared/preferences/user-preferences';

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
  const value = readUserPreferences(storage).walletHints.lastSolanaWalletId;
  return SUPPORTED_SOLANA_WALLET_IDS.has(value as SolanaWalletProviderInfo['id'])
    ? value as SolanaWalletProviderInfo['id']
    : undefined;
}

export function storeSolanaWalletId(
  walletId: SolanaWalletProviderInfo['id'],
  storage: Pick<Storage, 'setItem'> & Partial<Pick<Storage, 'getItem'>> = localStorage,
): void {
  setUserPreference('walletHints', 'lastSolanaWalletId', walletId, storage);
}

export function clearStoredSolanaWalletId(
  storage: Pick<Storage, 'setItem'> & Partial<Pick<Storage, 'getItem'>> = localStorage,
): void {
  setUserPreference('walletHints', 'lastSolanaWalletId', undefined, storage);
}
