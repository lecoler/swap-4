import type { WalletId } from './wallet-types';
import {
  readUserPreferences,
  setUserPreference,
  updateUserPreferences,
} from '../../../../shared/preferences/user-preferences';

const WALLET_IDS: WalletId[] = ['metamask', 'tokenpocket', 'okx', 'binance', 'gate', 'injected'];

function storageAvailable(storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | undefined): storage is Pick<
  Storage,
  'getItem' | 'setItem' | 'removeItem'
> {
  return Boolean(storage);
}

export function getStoredWalletId(
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | undefined = localStorage,
): WalletId | undefined {
  if (!storageAvailable(storage)) return undefined;
  const value = readUserPreferences(storage).walletHints.lastEvmWalletId;
  return WALLET_IDS.includes(value as WalletId) ? (value as WalletId) : undefined;
}

export function storeWalletId(walletId: WalletId, storage: Pick<Storage, 'setItem'> & Partial<Pick<Storage, 'getItem'>> = localStorage): void {
  // 只保存钱包类型，不保存账户、签名、session token 或 provider 对象。
  setUserPreference('walletHints', 'lastEvmWalletId', walletId, storage);
}

export function clearStoredWalletId(
  storage: Pick<Storage, 'setItem'> & Partial<Pick<Storage, 'getItem'>> = localStorage,
): void {
  setUserPreference('walletHints', 'lastEvmWalletId', undefined, storage);
}

export function storeWalletConnectionHint(
  walletId: WalletId,
  chainId: number | undefined,
  storage: Pick<Storage, 'setItem'> & Partial<Pick<Storage, 'getItem'>> = localStorage,
): void {
  updateUserPreferences((preferences) => {
    preferences.walletHints.lastEvmWalletId = walletId;
    if (chainId !== undefined) preferences.navigation.selectedEvmChainId = chainId;
  }, storage);
}
