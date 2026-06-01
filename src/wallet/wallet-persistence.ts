import type { WalletId } from './wallet-types';

const STORAGE_KEY = 'momoswap:last-wallet-id';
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
  const value = storage.getItem(STORAGE_KEY);
  return WALLET_IDS.includes(value as WalletId) ? (value as WalletId) : undefined;
}

export function storeWalletId(
  walletId: WalletId,
  storage: Pick<Storage, 'setItem'> = localStorage,
): void {
  // 只保存钱包类型，不保存账户、签名、session token 或 provider 对象。
  storage.setItem(STORAGE_KEY, walletId);
}

export function clearStoredWalletId(
  storage: Pick<Storage, 'removeItem'> = localStorage,
): void {
  storage.removeItem(STORAGE_KEY);
}
