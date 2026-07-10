import { logDevEvent } from '../../../../shared/debug/dev-event-log';
import { supportsAtomicBatch } from './eip5792';
import type { WalletState } from './wallet-types';

const atomicBatchCache = new Map<string, boolean>();
const atomicBatchInFlight = new Map<string, Promise<boolean>>();

function cacheKey(wallet: WalletState): string {
  return `${wallet.walletId}:${wallet.account.toLowerCase()}:${wallet.chainId}`;
}

export function loadAtomicBatchSupport(wallet: WalletState): Promise<boolean> {
  const key = cacheKey(wallet);
  if (atomicBatchCache.has(key)) return Promise.resolve(atomicBatchCache.get(key) as boolean);
  const existing = atomicBatchInFlight.get(key);
  if (existing) return existing;

  const promise = supportsAtomicBatch(wallet)
    .then((supported) => {
      atomicBatchCache.set(key, supported);
      if (__DEV_EVENT_LOG__) {
        logDevEvent('wallet', 'capabilities:loaded', {
          walletId: wallet.walletId,
          account: wallet.account,
          chainId: wallet.chainId,
          atomicBatchSupported: supported,
        });
      }
      return supported;
    })
    .finally(() => {
      atomicBatchInFlight.delete(key);
    });

  atomicBatchInFlight.set(key, promise);
  return promise;
}

export function refreshAtomicBatchSupport(wallet: WalletState): Promise<boolean> {
  const key = cacheKey(wallet);
  atomicBatchCache.delete(key);
  return loadAtomicBatchSupport(wallet);
}

export function clearWalletCapabilitiesCacheForTests(): void {
  atomicBatchCache.clear();
  atomicBatchInFlight.clear();
}
