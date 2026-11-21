import type { Address, Hex } from 'viem';
import { writeLocalStorageValue } from '../../../../shared/storage/local-storage-cache-recovery';
import { bscLimitTargetPriceKey } from '../../../../shared/storage/local-storage-evm-keys';

type TargetPrice = { tokenSide: 'tokenIn' | 'tokenOut'; usd: string };
const memoryOnly = new Map<string, TargetPrice>();

export function saveOrderTargetPrice(maker: Address, hash: Hex, price: TargetPrice) {
  const key = bscLimitTargetPriceKey(maker, hash);
  memoryOnly.set(key, price);
  try {
    if (writeLocalStorageValue(window.localStorage, key, JSON.stringify(price)).ok) memoryOnly.delete(key);
  } catch {
    // Wallet browsers can deny storage access. Keep the price for this session.
  }
}

export function readOrderTargetPrice(maker: Address, hash: Hex): TargetPrice | undefined {
  const key = bscLimitTargetPriceKey(maker, hash);
  const cached = memoryOnly.get(key);
  if (cached) return cached;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return undefined;
    const price = JSON.parse(raw);
    if ((price?.tokenSide === 'tokenIn' || price?.tokenSide === 'tokenOut') && typeof price.usd === 'string'
      && price.usd.length <= 80 && /^\d+(?:\.\d+)?$/.test(price.usd) && /[1-9]/.test(price.usd)) return price;
  } catch {
    // A missing or unreadable local record leaves the signed exchange rate available.
  }
}
